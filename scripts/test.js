const { spawnSync } = require("child_process");
const { mkdtempSync, rmSync } = require("fs");
const { tmpdir } = require("os");
const { join } = require("path");
const esbuild = require("esbuild");

const testDir = mkdtempSync(join(tmpdir(), "code-suite-tests-"));
const testBundles = [
  join(testDir, "editor-performance.test.cjs"),
  join(testDir, "executor.test.cjs"),
  join(testDir, "python-graphs.test.cjs"),
  join(testDir, "matlab-session.test.cjs"),
  join(testDir, "shared-context.test.cjs"),
  join(testDir, "inline-code.test.cjs"),
  join(testDir, "block-options.test.cjs"),
  join(testDir, "code-block-widget.test.cjs"),
  join(testDir, "reading-code-block.test.cjs"),
  join(testDir, "code-block-tab.test.cjs"),
  join(testDir, "output-record.test.cjs"),
  join(testDir, "output-store.test.cjs"),
  join(testDir, "baked-output.test.cjs"),
  join(testDir, "move-code-block.test.cjs"),
  join(testDir, "markdown-code-context.test.cjs"),
];
let exitCode = 1;

try {
  esbuild.buildSync({
    entryPoints: [
      "tests/editor-performance.test.ts",
      "tests/executor.test.ts",
      "tests/python-graphs.test.ts",
      "tests/matlab-session.test.ts",
      "tests/shared-context.test.ts",
      "tests/inline-code.test.ts",
      "tests/block-options.test.ts",
      "tests/code-block-widget.test.ts",
      "tests/reading-code-block.test.ts",
      "tests/code-block-tab.test.ts",
      "tests/output-record.test.ts",
      "tests/output-store.test.ts",
      "tests/baked-output.test.ts",
      "tests/move-code-block.test.ts",
      "tests/markdown-code-context.test.ts",
    ],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    outdir: testDir,
    outExtension: { ".js": ".cjs" },
    loader: { ".py": "text" },
    alias: { obsidian: "./tests/obsidian-stub.ts" },
    logLevel: "silent",
  });

  const result = spawnSync(process.execPath, ["--test", ...testBundles], {
    env: process.env,
    stdio: "inherit",
  });
  exitCode = result.status ?? 1;
  if (exitCode === 0) {
    const configuredPython = process.env.CODE_SUITE_PYTHON;
    const python = configuredPython || (process.platform === "win32" ? "python" : "python3");
    const pythonResult = spawnSync(
      python,
      ["-m", "unittest", "discover", "-s", "tests", "-p", "test_matlab_worker.py"],
      { env: process.env, stdio: "inherit" },
    );
    if (pythonResult.error) {
      if (!configuredPython && pythonResult.error.code === "ENOENT") {
        console.warn(`Skipping MATLAB worker tests: ${python} was not found. Set CODE_SUITE_PYTHON to require a specific interpreter.`);
        exitCode = 0;
      } else {
        throw pythonResult.error;
      }
    } else {
      exitCode = pythonResult.status ?? 1;
    }
  }
} finally {
  rmSync(testDir, { recursive: true, force: true });
}

process.exit(exitCode);
