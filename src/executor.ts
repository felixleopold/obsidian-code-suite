/**
 * Code execution engine — runs code, captures stdout/stderr/images,
 * supports cancel, stdin, and custom environments.
 */

import { Platform } from "obsidian";
import { createAnsiStripper } from "./ansi";
import { parseExtraEnv, parseDotEnvFile, parseShellSourceFiles, type CodePluginSettings } from "./settings";
import { getChildProcess, getFs, getOs, getPath, getProcess, type NodeBuffer, type NodeChildProcessHandle, type NodeOS } from "./node-builtins";
import { executionScriptName, wrapPythonForGraphs } from "./python-graphs";

/** Runtime definitions */
const RUNTIMES: Record<string, { cmd: string; args: string[]; ext: string }> = {
  python:     { cmd: "python3",  args: ["-u"],      ext: ".py" },
  javascript: { cmd: "node",     args: [],           ext: ".js" },
  typescript: { cmd: "npx",      args: ["tsx"],      ext: ".ts" },
  bash:       { cmd: "bash",     args: [],           ext: ".sh" },
  zsh:        { cmd: "zsh",      args: [],           ext: ".sh" },
  shell:      { cmd: "sh",       args: [],           ext: ".sh" },
  powershell: { cmd: "pwsh",     args: ["-NoLogo", "-NoProfile", "-File"], ext: ".ps1" },
  ruby:       { cmd: "ruby",     args: [],           ext: ".rb" },
  lua:        { cmd: "lua",      args: [],           ext: ".lua" },
  perl:       { cmd: "perl",     args: [],           ext: ".pl" },
  r:          { cmd: "Rscript",  args: [],           ext: ".r" },
  go:         { cmd: "go",       args: ["run"],      ext: ".go" },
  php:        { cmd: "php",      args: [],           ext: ".php" },
  swift:      { cmd: "swift",    args: [],           ext: ".swift" },
  csharp:     { cmd: "dotnet",   args: ["run", "--file"], ext: ".cs" },
  c:          { cmd: "gcc",      args: [],           ext: ".c" },
  cpp:        { cmd: "g++",      args: [],           ext: ".cpp" },
};

/** Languages handled directly by this subprocess executor. */
export function isSubprocessExecutable(lang: string): boolean {
  return lang in RUNTIMES;
}

/** Executable fenced-block languages, including persistent session runtimes. */
export function isExecutable(lang: string): boolean {
  return lang === "matlab" || isSubprocessExecutable(lang);
}

/**
 * Make R's default graphics device a PNG in CODESUITE_OUTPUT_DIR instead of
 * Rplots.pdf, so plots (base, grid, ggplot) appear without code changes. Each
 * device opening gets its own number block (fig_1001.png, fig_2001.png, …) so
 * pages stay ordered across dev.off(). dev.new(width=, height=) sizes in inches.
 */
const R_GRAPHS_PREAMBLE = 'local({ d <- Sys.getenv("CODESUITE_OUTPUT_DIR"); n <- 0L; if (nzchar(d)) options(device = function(width = 7, height = 5, ...) { n <<- n + 1L; grDevices::png(file.path(d, sprintf("fig_%d%%03d.png", n)), width = width, height = height, units = "in", res = 144) }) })\n';

function isPosixShell(lang: string): boolean {
  return lang === "bash" || lang === "zsh" || lang === "shell";
}

/**
 * Convert a Windows path (`C:\Users\me\x`) to the WSL mount path
 * (`/mnt/c/Users/me/x`) that a WSL shell can resolve. Paths that aren't
 * drive-letter absolute are returned with backslashes normalized to slashes.
 */
function toWslPath(winPath: string): string {
  const m = /^([A-Za-z]):[\\/](.*)$/.exec(winPath);
  if (!m) return winPath.replace(/\\/g, "/");
  return `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, "/")}`;
}

/**
 * Heuristic: does this POSIX-shell interpreter look like WSL on Windows?
 * A bare command name (no path separator) resolves via PATH, where the default
 * `bash` on Windows is the System32 WSL launcher; explicit `wsl.exe` or
 * `System32\bash.exe` paths are WSL too.
 */
function isWslInterpreter(cmd: string): boolean {
  if (!/[\\/]/.test(cmd)) return true;
  return /(?:^|[\\/])wsl(?:\.exe)?$/i.test(cmd) || /system32[\\/]bash\.exe$/i.test(cmd);
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function buildShellSourcePreamble(sourceFiles: string[]): string {
  if (sourceFiles.length === 0) return "";
  return sourceFiles.map((filePath) => {
    const quotedPath = shellQuote(filePath);
    const quotedError = shellQuote(`CodeSuite: source file not readable: ${filePath}`);
    return [
      `if [ -r ${quotedPath} ]; then`,
      `  . ${quotedPath}`,
      "else",
      `  printf '%s\n' ${quotedError} >&2`,
      "  exit 1",
      "fi",
    ].join("\n");
  }).join("\n") + "\n";
}

function prependPhpOpenTag(code: string): string {
  const shebang = code.match(/^(#![^\n]*(?:\n|$))/);
  const bodyStart = shebang ? shebang[0].length : 0;
  const body = code.slice(bodyStart);
  if (/^\s*<\?/i.test(body)) return code;
  return code.slice(0, bodyStart) + "<?php\n" + body;
}

export type OutputFigure =
  | { kind: "image"; data: string; figureIndex: number }
  | { kind: "widget"; html: string; figureIndex: number };

export interface ExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  /** Killed by the execution timeout (or output-size cap), not the user. */
  killed: boolean;
  /** Killed because the user clicked Stop. */
  cancelled: boolean;
  /** Captured figures in creation order (matplotlib PNGs and Plotly HTML widgets). */
  figures: OutputFigure[];
}

/** Handle to a running process — allows cancel + stdin */
export interface RunningProcess {
  /** Promise that resolves when the process completes */
  promise: Promise<ExecutionResult>;
  /** Kill the running process */
  cancel: () => void;
  /** Write to stdin */
  writeStdin: (text: string) => void;
  /** Close stdin */
  closeStdin: () => void;
}

/**
 * Resolve the working directory for code execution.
 */
function resolveExecutionCwd(
  settings: CodePluginSettings,
  vaultPath: string | undefined,
  os: NodeOS,
): string {
  switch (settings.executionCwd) {
    case "vault":
      return vaultPath || os.homedir();
    case "custom":
      return settings.executionCwdCustom || os.homedir();
    case "home":
    default:
      return os.homedir();
  }
}

interface PythonNote {
  path: string;
  interpreter: unknown;
}

export function resolvePythonInterpreter(
  settings: Pick<CodePluginSettings, "pythonPath" | "useNoteVenv">,
  vaultPath?: string,
  note?: PythonNote,
): string {
  if (note && vaultPath) {
    const path = getPath();
    const folder = path.join(vaultPath, path.dirname(note.path));
    if (typeof note.interpreter === "string" && note.interpreter.trim()) {
      return path.isAbsolute(note.interpreter) ? note.interpreter : path.join(folder, note.interpreter);
    }
    if (settings.useNoteVenv) {
      const interpreter = getOs().platform() === "win32"
        ? path.join(folder, ".venv", "Scripts", "python.exe")
        : path.join(folder, ".venv", "bin", "python");
      if (getFs().existsSync(interpreter)) return interpreter;
    }
  }
  return settings.pythonPath || RUNTIMES.python.cmd;
}

/**
 * Start code execution. Returns a RunningProcess handle.
 */
export function startExecution(
  code: string,
  lang: string,
  settings: CodePluginSettings,
  callbacks?: {
    onStdout?: (data: string) => void;
    onStderr?: (data: string) => void;
  },
  vaultPath?: string,
  note?: PythonNote,
): RunningProcess {
  if (!Platform.isDesktop) {
    const result: ExecutionResult = {
      stdout: "", stderr: "Code execution is only available on desktop.",
      exitCode: 1, killed: false, cancelled: false, figures: [],
    };
    return {
      promise: Promise.resolve(result),
      cancel: () => {},
      writeStdin: () => {},
      closeStdin: () => {},
    };
  }

  const runtime = RUNTIMES[lang];
  if (!runtime) {
    const result: ExecutionResult = {
      stdout: "", stderr: `No runtime for: ${lang}`,
      exitCode: 1, killed: false, cancelled: false, figures: [],
    };
    return {
      promise: Promise.resolve(result),
      cancel: () => {},
      writeStdin: () => {},
      closeStdin: () => {},
    };
  }

  // Node.js builtins are required for code execution (desktop only, guarded by Platform.isDesktop above).
  // Reached via window.require (Electron's Node bridge) through typed accessors.
  const { spawn } = getChildProcess();
  const fs = getFs();
  const os = getOs();
  const path = getPath();

  // Temp dir for this execution
  const execId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const tmpDir = path.join(os.tmpdir(), `ocode-${execId}`);
  fs.mkdirSync(tmpDir, { recursive: true });

  // Any runtime may write fig_N.png / fig_N.html here (CODESUITE_OUTPUT_DIR);
  // the files are collected after the process exits.
  const imgDir = path.join(tmpDir, "images");
  fs.mkdirSync(imgDir);
  const tmpFile = path.join(tmpDir, executionScriptName(lang, runtime.ext));

  // Capture Python and R graphs
  let execCode = code;
  if (lang === "python") {
    execCode = wrapPythonForGraphs(code, imgDir, settings.interactivePlots, settings.embedPlotlyJs, settings.matplotlibStyle);
  } else if (lang === "r") {
    execCode = R_GRAPHS_PREAMBLE + code;
  }

  if (lang === "php" && settings.autoPrependPhpOpenTag) {
    execCode = prependPhpOpenTag(execCode);
  }

  if (isPosixShell(lang)) {
    const sourcePreamble = buildShellSourcePreamble(parseShellSourceFiles(settings.shellSourceFiles));
    if (sourcePreamble) {
      execCode = sourcePreamble + execCode;
    }
  }

  // For bash/shell: wrap sudo to use -S flag so passwords can be entered via stdin input bar
  if (isPosixShell(lang) && /\bsudo\b/.test(execCode)) {
    execCode = "sudo() { command sudo -S \"$@\"; }\n" + execCode;
  }

  fs.writeFileSync(tmpFile, execCode, "utf-8");

  // Determine command
  let cmd = runtime.cmd;
  if (lang === "python") {
    cmd = resolvePythonInterpreter(settings, vaultPath, note);
  } else if (lang === "javascript" && settings.nodePath) {
    cmd = settings.nodePath;
  } else if (lang === "bash" && settings.bashPath) {
    cmd = settings.bashPath;
  } else if (lang === "zsh" && settings.zshPath) {
    cmd = settings.zshPath;
  } else if (lang === "shell" && settings.shPath) {
    cmd = settings.shPath;
  } else if (lang === "r" && settings.rPath) {
    cmd = settings.rPath;
  } else if (lang === "csharp" && settings.dotnetPath) {
    cmd = settings.dotnetPath;
  }

  // Build env. Order of precedence (later overrides earlier):
  //   process.env  <  .env file (shared)  <  extraEnv (settings)
  // .env values are loaded first so users can keep shared secrets in a file
  // and override or add note-specific values via the settings UI.
  const dotEnv = parseDotEnvFile(settings.envFilePath);
  const extraEnv = parseExtraEnv(settings.extraEnv);
  const env: Record<string, string | undefined> = { ...getProcess().env, ...dotEnv, ...extraEnv, CODESUITE_OUTPUT_DIR: imgDir };

  // On macOS, GUI apps (like Obsidian) don't inherit the user's shell PATH,
  // so Homebrew tools (/opt/homebrew/bin on Apple Silicon, /usr/local/bin on Intel)
  // are not found. Prepend the common locations so brew/node/python etc. work.
  if (os.platform() === "darwin") {
    const brewPaths = ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/local/sbin"];
    const existing = new Set((env["PATH"] || "").split(path.delimiter));
    const missing = brewPaths.filter((p) => !existing.has(p));
    if (missing.length > 0) {
      env["PATH"] = missing.join(path.delimiter) + path.delimiter + (env["PATH"] || "");
    }
  }

  // Activate the selected virtualenv for Python, or the global one for other languages.
  const pythonPath = lang === "python" && cmd !== RUNTIMES.python.cmd ? cmd : settings.pythonPath;
  if (pythonPath) {
    const venvBin = path.dirname(pythonPath);
    const venvDir = path.dirname(venvBin);
    if (fs.existsSync(path.join(venvDir, "pyvenv.cfg"))) {
      env["VIRTUAL_ENV"] = venvDir;
      env["PATH"] = venvBin + path.delimiter + (env["PATH"] || "");
    }
  }

  // Keep .NET's first-run welcome banner out of the output panel.
  if (lang === "csharp") env["DOTNET_NOLOGO"] ??= "1";

  // npx and its /usr/bin/env node launcher must use the configured Node installation.
  if ((lang === "javascript" || lang === "typescript") && settings.nodePath) {
    env["PATH"] = path.dirname(settings.nodePath) + path.delimiter + (env["PATH"] || "");
  }

  // On Windows, WSL shells can't resolve the Windows temp path we just wrote
  // (backslashes are mangled crossing into WSL, and the file lives at
  // /mnt/c/… in WSL's filesystem). Translate the script path for them. The
  // cwd we pass to spawn is auto-translated by WSL, so only the arg needs it.
  let scriptArg = tmpFile;
  if (os.platform() === "win32" && isPosixShell(lang)) {
    const useWsl = settings.wslMode === "on" ? true
      : settings.wslMode === "off" ? false
      : isWslInterpreter(cmd);
    if (useWsl) scriptArg = toWslPath(tmpFile);
  }

  const args = [...runtime.args];
  if (settings.shellLogin && (lang === "bash" || lang === "zsh")) {
    args.unshift(lang === "zsh" ? "-l" : "--login");
  }
  args.push(scriptArg);
  // C and C++ compile first; a successful build then runs this executable.
  const compiledProgram = lang === "c" || lang === "cpp"
    ? path.join(tmpDir, os.platform() === "win32" ? "program.exe" : "program")
    : null;
  if (compiledProgram) args.push("-o", compiledProgram, ...(lang === "c" ? ["-lm"] : []));
  let proc!: NodeChildProcessHandle;
  let killed = false;
  let cancelled = false;
  let finished = false;
  let stdout = "";
  let stderr = "";
  // Input sent while C/C++ compiles is held for the compiled program.
  let pendingStdin: string | null = compiledProgram ? "" : null;
  let pendingStdinEnd = false;

  const cwd = resolveExecutionCwd(settings, vaultPath, os);

  const killProcessTree = () => {
    if (finished || !proc.pid) return;
    if (os.platform() === "win32") {
      const result = getChildProcess().spawnSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
        stdio: ["ignore", "ignore", "ignore"],
      });
      if (result.status === 0) return;
    } else {
      try {
        getProcess().kill(-proc.pid, "SIGKILL");
        return;
      } catch { /* the process group may already have exited */ }
    }
    proc.kill("SIGKILL");
  };

  const timer = window.setTimeout(() => {
    killed = true;
    killProcessTree();
  }, settings.executionTimeout);

  const promise = new Promise<ExecutionResult>((resolve) => {
    const launch = (command: string, commandArgs: string[]) => {
      const reportLaunchError = (err: unknown) => {
        finished = true;
        window.clearTimeout(timer);
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* cleanup is best-effort */ }
        const detail = err instanceof Error ? err.message : String(err);
        const hint = lang === "python" && path.isAbsolute(cmd)
          ? "Check that this Python interpreter exists and is executable."
          : `Make sure ${cmd} is installed and in your PATH.`;
        const message = command === cmd
          ? `Failed to run ${cmd}: ${detail}\n${hint}`
          : `Failed to run the compiled program: ${detail}`;
        callbacks?.onStderr?.(message);
        resolve({
          stdout: "",
          stderr: message,
          exitCode: 1, killed: false, cancelled: false, figures: [],
        });
      };
      try {
        proc = spawn(command, commandArgs, {
          cwd,
          env,
          shell: false,
          // A separate process group lets Stop terminate launcher descendants too.
          detached: os.platform() !== "win32",
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (err) {
        reportLaunchError(err);
        return;
      }
      // A program may exit before reading its input; ignore the resulting EPIPE.
      proc.stdin?.on("error", () => {});

      const stripStdout = createAnsiStripper();
      const stripStderr = createAnsiStripper();

      proc.stdout?.on("data", (data: NodeBuffer) => {
        const text = stripStdout(data.toString());
        if (!text) return;
        stdout += text;
        callbacks?.onStdout?.(text);
        if (stdout.length > 200_000) {
          stdout = stdout.slice(0, 200_000) + "\n... (output truncated)";
          killed = true;
          killProcessTree();
        }
      });

      proc.stderr?.on("data", (data: NodeBuffer) => {
        const text = stripStderr(data.toString());
        if (!text) return;
        stderr += text;
        callbacks?.onStderr?.(text);
        if (stderr.length > 100_000) {
          stderr = stderr.slice(0, 100_000) + "\n... (stderr truncated)";
        }
      });

      proc.on("close", (exitCode: number | null) => {
        if (compiledProgram && command === cmd && exitCode === 0 && !killed && !cancelled) {
          const queuedStdin = pendingStdin;
          pendingStdin = null;
          launch(compiledProgram, []);
          try {
            if (queuedStdin) proc.stdin?.write(queuedStdin);
            if (pendingStdinEnd) proc.stdin?.end();
          } catch { /* stdin may already be closed */ }
          return;
        }
        finished = true;
        window.clearTimeout(timer);

        // Collect figures keyed by counter index so sentinels in stdout can be
        // matched to the right file even if some saves failed.
        const figureMap = new Map<number, OutputFigure>();
        try {
          if (fs.existsSync(imgDir)) {
            for (const f of fs.readdirSync(imgDir)) {
              const m = /^fig_(\d+)\.(png|html)$/.exec(f);
              if (!m) continue;
              const figureIndex = parseInt(m[1], 10);
              if (m[2] === "png") {
                const data = fs.readFileSync(path.join(imgDir, f)).toString("base64");
                figureMap.set(figureIndex, { kind: "image", data, figureIndex });
              } else {
                const html = fs.readFileSync(path.join(imgDir, f), "utf-8");
                figureMap.set(figureIndex, { kind: "widget", html, figureIndex });
              }
            }
          }
        } catch { /* figure collection is best-effort */ }
        const figures = Array.from(figureMap.entries())
          .sort(([a], [b]) => a - b)
          .map(([, fig]) => fig);

        // Cleanup
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* cleanup is best-effort */ }

        resolve({ stdout, stderr, exitCode, killed, cancelled, figures });
      });

      proc.on("error", reportLaunchError);
    };

    launch(cmd, args);
  });

  return {
    promise,
    cancel: () => {
      if (finished) return;
      cancelled = true;
      killProcessTree();
    },
    writeStdin: (text: string) => {
      if (pendingStdin !== null) {
        pendingStdin += text;
        return;
      }
      try { proc.stdin?.write(text); } catch { /* stdin may already be closed */ }
    },
    closeStdin: () => {
      if (pendingStdin !== null) {
        pendingStdinEnd = true;
        return;
      }
      try { proc.stdin?.end(); } catch { /* stdin may already be closed */ }
    },
  };
}
