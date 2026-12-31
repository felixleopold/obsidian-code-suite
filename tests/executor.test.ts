import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createAnsiStripper } from "../src/ansi";
import { resolvePythonInterpreter, startExecution } from "../src/executor";
import { DEFAULT_SETTINGS } from "../src/settings";

// Exclude the host's Homebrew paths to model a GUI session with no system Node.
Object.assign(globalThis, {
  window: {
    require: (id: string): unknown => id === "os"
      ? { ...os, platform: () => process.platform === "darwin" ? "linux" : process.platform }
      : require(id),
    setTimeout,
    clearTimeout,
  },
});

test("Python prefers the note interpreter, then its enabled .venv, then the global path", () => {
  const vault = mkdtempSync(join(os.tmpdir(), "code-suite-vault-"));
  try {
    const note = { path: "Projects/Example/Analysis.md", interpreter: undefined };
    const settings = { pythonPath: "global-python", useNoteVenv: true };
    const windows = os.platform() === "win32";
    const venvBin = join(vault, "Projects", "Example", ".venv", windows ? "Scripts" : "bin");
    const venvPython = join(venvBin, windows ? "python.exe" : "python");

    assert.equal(resolvePythonInterpreter(settings, vault, note), "global-python");
    mkdirSync(venvBin, { recursive: true });
    writeFileSync(venvPython, "");
    assert.equal(resolvePythonInterpreter(settings, vault, note), venvPython);
    assert.equal(resolvePythonInterpreter(DEFAULT_SETTINGS, vault, note), "python3");
    assert.equal(resolvePythonInterpreter({ ...settings, useNoteVenv: false }, vault, note), "global-python");

    const relative = { ...note, interpreter: "../shared venv/bin/python" };
    assert.equal(resolvePythonInterpreter(settings, vault, relative), join(vault, "Projects", "shared venv", "bin", "python"));
    const absolute = join(vault, "custom-python");
    assert.equal(resolvePythonInterpreter(settings, vault, { ...note, interpreter: absolute }), absolute);
  } finally {
    rmSync(vault, { recursive: true, force: true });
  }
});

test("TypeScript finds npx and its Node interpreter beside the configured nodePath", {
  skip: process.platform === "win32",
}, async () => {
  const bin = mkdtempSync(join(os.tmpdir(), "code-suite-node-"));
  try {
    symlinkSync(process.execPath, join(bin, "node"));
    // A local launcher verifies both npx lookup and its /usr/bin/env node shebang.
    writeFileSync(join(bin, "npx"), `#!/usr/bin/env node
if (process.argv[2] !== "tsx" || !process.argv[3].endsWith(".ts")) process.exit(2);
console.log("configured Node installation");
`, { mode: 0o755 });
    const result = await startExecution("const x: number = 42\nconsole.log(x)", "typescript", {
      ...DEFAULT_SETTINGS,
      nodePath: join(bin, "node"),
      extraEnv: "PATH=/usr/bin:/bin",
    }).promise;
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(result.stdout, "configured Node installation\n");
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});

test("process launch failures reach the output callback", async () => {
  const dir = mkdtempSync(join(os.tmpdir(), "code-suite-missing-node-"));
  try {
    let displayedError = "";
    const result = await startExecution("console.log(42)", "javascript", {
      ...DEFAULT_SETTINGS,
      nodePath: join(dir, "missing-node"),
    }, { onStderr: (data) => { displayedError += data; } }).promise;
    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /Failed to run .*missing-node/);
    assert.equal(displayedError, result.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("terminal escape sequences are removed from the output and the live callbacks", async () => {
  // What PowerShell 7 writes for Write-Verbose, with the first sequence split across two chunks.
  const code = String.raw`
    process.stderr.write("\x1b[31mwarning\x1b[0m\n");
    process.stdout.write("hello world\n\x1b[33");
    setTimeout(() => { process.stdout.write(";1mVERBOSE: hello world\x1b[0m\n"); }, 200);
  `;
  let liveStdout = "";
  let liveStderr = "";
  const result = await startExecution(code, "javascript", { ...DEFAULT_SETTINGS, nodePath: process.execPath }, {
    onStdout: (data) => { liveStdout += data; },
    onStderr: (data) => { liveStderr += data; },
  }).promise;
  assert.equal(result.stdout, "hello world\nVERBOSE: hello world\n");
  assert.equal(result.stderr, "warning\n");
  assert.equal(liveStdout, result.stdout);
  assert.equal(liveStderr, result.stderr);
});

test("a chunk with only escape sequences does not reach the live callbacks", async () => {
  // The output panel ends every stderr chunk with a newline, so an empty one would add a blank line.
  const code = String.raw`process.stdout.write("\x1b[0m"); process.stderr.write("\x1b[0m");`;
  const chunks: string[] = [];
  const result = await startExecution(code, "javascript", { ...DEFAULT_SETTINGS, nodePath: process.execPath }, {
    onStdout: (data) => { chunks.push(data); },
    onStderr: (data) => { chunks.push(data); },
  }).promise;
  assert.equal(result.exitCode, 0, result.stderr);
  assert.deepEqual(chunks, []);
});

test("the escape sequence filter handles each kind of sequence at any split point", () => {
  const cases: [string, string][] = [
    ["\x1b[33;1mVERBOSE: hello\x1b[0m\n", "VERBOSE: hello\n"],
    ["\x1b[38;2;255;0;0mred\x1b[39;49m \x1b[2K\x1b[?25lok", "red ok"],
    ["\x1b[31mtput\x1b(B\x1b[m\n", "tput\n"],
    ["\x1b]8;;https://example.com\x1b\\link\x1b]8;;\x1b\\\n", "link\n"],
    ["\x1b]0;title\x07text\n", "text\n"],
    ["plain [33;1m text, tabs\tand é 你好\r\n", "plain [33;1m text, tabs\tand é 你好\r\n"],
  ];
  for (const [input, expected] of cases) {
    for (let split = 0; split <= input.length; split++) {
      const strip = createAnsiStripper();
      assert.equal(strip(input.slice(0, split)) + strip(input.slice(split)), expected, `${JSON.stringify(input)} split at ${split}`);
    }
    const strip = createAnsiStripper();
    assert.equal([...input].map(strip).join(""), expected, `${JSON.stringify(input)} one character at a time`);
  }
});

test("an unterminated escape sequence does not hold back later output", () => {
  const strip = createAnsiStripper();
  assert.equal(strip("\x1b]never closed") + strip("\nnext line\n"), "never closed\nnext line\n");
  assert.ok(createAnsiStripper()("\x1b]" + "x".repeat(10_000)).endsWith("x".repeat(10_000)));
});

test("C# runs the code file even when the working directory contains a project", {
  skip: !/^10\.|^[1-9]\d+\./.test(spawnSync("dotnet", ["--version"], { encoding: "utf8" }).stdout ?? ""),
}, async () => {
  const dir = mkdtempSync(join(os.tmpdir(), "code-suite-dotnet-"));
  try {
    writeFileSync(join(dir, "WrongProject.csproj"), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>');
    writeFileSync(join(dir, "Program.cs"), 'System.Console.WriteLine("WRONG_PROJECT");');
    const result = await startExecution('System.Console.WriteLine("EXPECTED_BLOCK");', "csharp", {
      ...DEFAULT_SETTINGS,
      executionCwd: "custom",
      executionCwdCustom: dir,
      // Cold SDK compilation on hosted Windows runners can exceed 30 seconds.
      executionTimeout: 120_000,
    }).promise;
    const diagnostics = JSON.stringify({
      exitCode: result.exitCode,
      killed: result.killed,
      cancelled: result.cancelled,
      stdout: result.stdout,
      stderr: result.stderr,
    });
    assert.equal(result.killed, false, diagnostics);
    assert.equal(result.cancelled, false, diagnostics);
    assert.equal(result.exitCode, 0, diagnostics);
    assert.match(result.stdout, /EXPECTED_BLOCK/, diagnostics);
    assert.doesNotMatch(result.stdout, /WRONG_PROJECT/, diagnostics);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("C++ input sent during compilation reaches the program, which can be cancelled", {
  skip: spawnSync("g++", ["--version"]).status !== 0,
}, async () => {
  const code = '#include <iostream>\n#include <string>\nint main() { std::string name; std::cout << "NAME?" << std::endl; std::getline(std::cin, name); std::cout << "HELLO " << name << std::endl; std::getline(std::cin, name); }';
  let output = "";
  const running = startExecution(code, "cpp", { ...DEFAULT_SETTINGS, executionTimeout: 60_000 }, {
    onStdout: (data) => {
      output += data;
      if (output.includes("HELLO ADA")) running.cancel();
    },
  });
  running.writeStdin("ADA\n");
  const result = await running.promise;
  assert.equal(result.cancelled, true, result.stderr);
  assert.equal(result.killed, false, result.stderr);
  assert.equal(result.stdout.replace(/\r\n/g, "\n"), "NAME?\nHELLO ADA\n");
});

test("C compile errors are reported without running a program", {
  skip: spawnSync("gcc", ["--version"]).status !== 0,
}, async () => {
  const result = await startExecution("int main(void) { return missing; }", "c", DEFAULT_SETTINGS).promise;
  assert.notEqual(result.exitCode, 0);
  assert.match(result.stderr, /missing/);
});

for (const reason of ["cancel", "timeout"] as const) {
  test(`${reason} terminates a launcher's child before it can produce later output`, async () => {
    const childCode = 'console.log("CHILD_READY"); setTimeout(() => { console.log("CHILD_SURVIVED"); }, 4000);';
    const code = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(childCode)}], { stdio: ["ignore", "inherit", "inherit"] }); setInterval(() => {}, 1000);`;
    let childReady = false;
    const started = Date.now();
    const running = startExecution(code, "javascript", {
      ...DEFAULT_SETTINGS,
      nodePath: process.execPath,
      executionTimeout: reason === "timeout" ? 1500 : 10_000,
    }, {
      onStdout: (data) => {
        if (data.includes("CHILD_READY")) {
          childReady = true;
          if (reason === "cancel") running.cancel();
        }
      },
    });
    try {
      const result = await running.promise;
      assert.equal(childReady, true, result.stderr);
      assert.equal(result.cancelled, reason === "cancel");
      assert.equal(result.killed, reason === "timeout");
      assert.doesNotMatch(result.stdout, /CHILD_SURVIVED/);
      assert.ok(Date.now() - started < 3000, "execution must settle before the child finishes naturally");
    } finally {
      running.cancel();
    }
  });
}

test("R plots are captured from the default graphics device", {
  skip: spawnSync("Rscript", ["--version"]).status !== 0,
}, async () => {
  const result = await startExecution("plot(1:3)\ndev.off()\nhist(1:3)\ncat('done\\n')", "r", DEFAULT_SETTINGS).promise;
  assert.equal(result.exitCode, 0, result.stderr);
  assert.deepEqual(result.figures.map((figure) => [figure.kind, figure.figureIndex]), [["image", 1001], ["image", 2001]]);
});
