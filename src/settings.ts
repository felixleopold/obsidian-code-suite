/** Settings types and defaults for CodeSuite plugin */

import { getFs } from "./node-builtins";
import type { CodeBlockIndentation } from "./code-block-tab";

/** All bundled Shiki themes available */
export const BUNDLED_THEMES: Record<string, string> = {
  // ── Gruvbox ──
  "gruvbox-dark-hard": "Gruvbox Dark Hard",
  "gruvbox-dark-medium": "Gruvbox Dark Medium",
  "gruvbox-dark-soft": "Gruvbox Dark Soft",
  "gruvbox-light-hard": "Gruvbox Light Hard",
  "gruvbox-light-medium": "Gruvbox Light Medium",
  "gruvbox-light-soft": "Gruvbox Light Soft",
  // ── Catppuccin ──
  "catppuccin-frappe": "Catppuccin Frappé",
  "catppuccin-latte": "Catppuccin Latte",
  "catppuccin-macchiato": "Catppuccin Macchiato",
  "catppuccin-mocha": "Catppuccin Mocha",
  // ── GitHub ──
  "github-dark": "GitHub Dark",
  "github-dark-default": "GitHub Dark Default",
  "github-dark-dimmed": "GitHub Dark Dimmed",
  "github-dark-high-contrast": "GitHub Dark High Contrast",
  "github-light": "GitHub Light",
  "github-light-default": "GitHub Light Default",
  "github-light-high-contrast": "GitHub Light High Contrast",
  // ── Material ──
  "material-theme": "Material Theme",
  "material-theme-darker": "Material Darker",
  "material-theme-lighter": "Material Lighter",
  "material-theme-ocean": "Material Ocean",
  "material-theme-palenight": "Material Palenight",
  // ── Ayu ──
  "ayu-dark": "Ayu Dark",
  "ayu-light": "Ayu Light",
  "ayu-mirage": "Ayu Mirage",
  // ── Rose Pine ──
  "rose-pine": "Rosé Pine",
  "rose-pine-dawn": "Rosé Pine Dawn",
  "rose-pine-moon": "Rosé Pine Moon",
  // ── Vitesse ──
  "vitesse-black": "Vitesse Black",
  "vitesse-dark": "Vitesse Dark",
  "vitesse-light": "Vitesse Light",
  // ── Kanagawa ──
  "kanagawa-dragon": "Kanagawa Dragon",
  "kanagawa-lotus": "Kanagawa Lotus",
  "kanagawa-wave": "Kanagawa Wave",
  // ── Everforest ──
  "everforest-dark": "Everforest Dark",
  "everforest-light": "Everforest Light",
  // ── Dracula ──
  "dracula": "Dracula",
  "dracula-soft": "Dracula Soft",
  // ── Solarized ──
  "solarized-dark": "Solarized Dark",
  "solarized-light": "Solarized Light",
  // ── Night Owl ──
  "night-owl": "Night Owl",
  "night-owl-light": "Night Owl Light",
  // ── One ──
  "one-dark-pro": "One Dark Pro",
  "one-light": "One Light",
  // ── Horizon ──
  "horizon": "Horizon",
  "horizon-bright": "Horizon Bright",
  // ── Tokyo Night ──
  "tokyo-night": "Tokyo Night",
  // ── Nord ──
  "nord": "Nord",
  // ── Monokai ──
  "monokai": "Monokai",
  // ── Others ──
  "andromeeda": "Andromeeda",
  "aurora-x": "Aurora X",
  "dark-plus": "Dark+ (VS Code)",
  "houston": "Houston",
  "laserwave": "Laserwave",
  "light-plus": "Light+ (VS Code)",
  "min-dark": "Min Dark",
  "min-light": "Min Light",
  "plastic": "Plastic",
  "poimandres": "Poimandres",
  "red": "Red",
  "slack-dark": "Slack Dark",
  "slack-ochin": "Slack Ochin",
  "snazzy-light": "Snazzy Light",
  "synthwave-84": "Synthwave '84",
  "vesper": "Vesper",
};

/** Custom theme stored in settings */
export interface CustomTheme {
  name: string;
  json: string; // Raw VS Code theme JSON
}

export type ExecutionCwdMode = "vault" | "home" | "custom";

export interface CodePluginSettings {
  theme: string;
  /** Automatically switch theme based on Obsidian's dark/light mode */
  autoTheme: boolean;
  /** Theme to use in dark mode when autoTheme is enabled */
  darkAutoTheme: string;
  /** Theme to use in light mode when autoTheme is enabled */
  lightAutoTheme: string;
  /**
   * Demo/recording only — NOT a user feature, no settings UI. When true, a
   * "CodeSuite: Cycle theme (demo)" command is registered so a keyboard shortcut
   * can flick through a curated theme list on camera. Enable by hand-editing
   * data.json in a scratch vault; leave false everywhere else.
   */
  demoThemeCycle?: boolean;
  /** Custom code font size in pixels. Null follows Obsidian's --code-size. */
  codeFontSize: number | null;
  /** Give ordinary Markdown inline code CodeSuite's stronger visual treatment. */
  styleInlineCode: boolean;
  /** Apply Shiki token colors to inline code prefixed with `{lang}`. */
  highlightInlineCode: boolean;
  showLineNumbers: boolean;
  showLanguageLabel: boolean;
  /**
   * Newline-separated fenced-code languages CodeSuite leaves for Obsidian or
   * another plugin to render. Built-in passthrough languages are kept separate.
   */
  additionalPassthroughLanguages: string;
  /** Soft-wrap long lines in reading view instead of showing a horizontal scrollbar. */
  wrapCodeInReadingView: boolean;
  /** Let Tab indent or align text while the cursor is inside a fenced code block. */
  enableCodeBlockTab: boolean;
  /** Whitespace inserted by Tab in fenced code blocks. */
  codeBlockIndentation: CodeBlockIndentation;
  enableExecution: boolean;
  /** Treat blocks as highlighted, non-executable code unless `static=false` overrides it. */
  staticBlocksByDefault: boolean;
  renderEmbeddedFiles: boolean;
  /**
   * When true, `html` code blocks render as a live HTML preview by default
   * instead of showing their source. Per-block `preview`/`source` fence flags
   * override this. Either way an eligible html block gets a Preview/Code toggle.
   */
  renderHtmlBlocks: boolean;
  /**
   * When true, rendered `html` blocks get a PDF/print export pill that saves or
   * prints just that block on an A4 page. Per-block `pdf`/`nopdf` fence flags
   * override this; `pdf` alone also makes a block render as a preview.
   */
  htmlBlockPdfExport: boolean;
  /**
   * When true, `html` blocks that contain `{{ … }}` are rendered as templates
   * (frontmatter/vars interpolated, `{{> partials }}` included, `{{#each}}`
   * looped) even without the explicit `template` fence flag. Off by default so
   * html blocks that legitimately contain `{{` — framework demos (Vue, Angular,
   * Handlebars) — are never rewritten; the per-block `template` flag is the safe
   * opt-in. Partials resolve against `codeImportsFolder`.
   */
  htmlTemplating: boolean;
  collapseEmbeds: boolean;
  wideCodeBlocks: boolean;
  /**
   * Show the "Clear execution session" button in the note tab/header bar.
   * Desktop only — the button is never added on mobile (no code execution there).
   */
  showClearSessionButton: boolean;
  executionTimeout: number;
  /**
   * Save each block's last output in the plugin folder and show it again when
   * the note is reopened, as long as the block's code is unchanged. Nothing is
   * written into the note. See output-store.ts.
   */
  persistOutputs: boolean;
  /** Days before a saved output is deleted, counted from its last run. 0 keeps them until cleared. */
  savedOutputDays: number;
  /** Working directory for code execution */
  executionCwd: ExecutionCwdMode;
  /** Custom working directory path (used when executionCwd is "custom") */
  executionCwdCustom: string;
  /** Custom Python path or virtualenv path (e.g. /path/to/venv/bin/python) */
  pythonPath: string;
  useNoteVenv: boolean;
  /** Python interpreter with a MATLAB-compatible Engine package installed. */
  matlabPythonPath: string;
  /** Close an idle per-note MATLAB Engine after this many milliseconds. */
  matlabSessionIdleTimeout: number;
  /** Custom Node.js path */
  nodePath: string;
  /** Custom path to the bash executable (used by the `bash` language). */
  bashPath: string;
  /** Custom path to the zsh executable (used by the `zsh` language). */
  zshPath: string;
  /** Custom path used by the `shell`/`sh` languages (default POSIX `/bin/sh`). */
  shPath: string;
  /** Custom path to Rscript (used by the `r` language). */
  rPath: string;
  /** Custom path to the dotnet executable (used by the `csharp` language). */
  dotnetPath: string;
  /**
   * Windows only: how to hand temp script paths to POSIX shells (bash/zsh/sh).
   * WSL bash lives in a Linux filesystem namespace, so a Windows path like
   * `C:\…\code.sh` must be translated to `/mnt/c/…/code.sh` before it can be
   * found. "auto" detects WSL from the interpreter; "on"/"off" force it.
   */
  wslMode: "auto" | "on" | "off";
  /** Automatically prepend `<?php` to PHP snippets that omit an opening tag. */
  autoPrependPhpOpenTag: boolean;
  /** Run Bash and Zsh code blocks as login shells. */
  shellLogin: boolean;
  /** Newline-separated absolute paths to shell files sourced before POSIX shell blocks run. */
  shellSourceFiles: string;
  /**
   * When true, each code block execution accumulates into a per-note session.
  * Later blocks can reference variables defined in earlier blocks (Python, Bash & Zsh).
   * The session lives in memory and resets when Obsidian is closed.
   */
  sharedContext: boolean;
  /** Extra environment variables for code execution (KEY=VALUE per line) */
  extraEnv: string;
  /**
   * Optional absolute path to a `.env` file. Variables defined there are
   * loaded into the process environment at execution time. `extraEnv` (and
   * any frontmatter overrides) take precedence over `.env` values.
   */
  envFilePath: string;
  /** Start every (non-embedded) code block collapsed in reading view / Live
   *  Preview. Blocks are always collapsible via their header (#32); this only
   *  controls the initial state. Per-block `collapsed`/`expanded` flags win. */
  inlineCollapsedByDefault: boolean;
  /**
   * Show CodeSuite's nested frontmatter (`code_vars:` / `template_context:`) as a
   * read-only "CodeSuite variables" list in reading view. These map-shaped fields
   * can't be displayed by Obsidian's Properties widget (#34) — CodeSuite always
   * hides the broken row so there's no orange "unsupported property type"
   * warning; this toggle additionally renders the values as a list below the
   * Properties widget. On by default: the values are useful and the panel is
   * unobtrusive; turn it off to just suppress the warning and render nothing.
   */
  showFrontmatterVarsPanel: boolean;
  /**
   * Register code file extensions (`.py`, `.js`, etc.) with Obsidian so they
   * appear in the file explorer and open in a CodeSuite editor view.
   */
  enableCodeFileView: boolean;
  /** Default folder (relative to vault root) for "Import code file as alias". */
  codeImportsFolder: string;
  /** User-imported VS Code themes */
  customThemes: CustomTheme[];
  /**
   * Render Plotly figures as interactive HTML widgets (zoom/pan/hover preserved)
   * instead of static PNG images. PNG fallback (the old behavior) needs the
   * `kaleido` package; the interactive path does not.
   */
  interactivePlots: boolean;
  /**
   * Embed plotly.js inline in interactive plot output so it works offline.
   * Larger output; when false, plotly.js is loaded from a CDN (needs internet).
   */
  embedPlotlyJs: boolean;
  /**
   * Matplotlib style applied before user code runs. Accepts any matplotlib
   * built-in style name (e.g. `dark_background`, `seaborn-v0_8`) or an
   * absolute path to a `.mplstyle` file. Leave blank to use matplotlib defaults.
   */
  matplotlibStyle: string;
  /**
   * Experimental: expose markdown tables to code as variables via a
   * `%% codesuite: <name> [as <shape>] %%` directive (or a `var | value`
   * header). Off by default.
   */
  experimentalTables: boolean;
  /**
   * Advanced / sharing feature, off by default — most users never touch it.
   * When true, the "Bake code outputs into note" / "Clear baked outputs"
   * commands become available and CodeSuite renders `codesuite-output` blocks as
   * output panels (reading view + live preview). Baking writes a code block's
   * captured output into the note markdown so it survives in contexts that only
   * see the raw `.md` — most importantly shared notes (NoteColab), where the
   * recipient's web viewer has no CodeSuite to re-run the code. See baked-output.ts.
   */
  bakedOutputs: boolean;
  /**
   * Vault folder (relative to root) where baked figures (e.g. matplotlib PNGs)
   * are written. Keeping figures as external files instead of inlining them as
   * base64 is what stops baked output from bloating the note. Created on demand.
   */
  bakedOutputsFolder: string;
  /**
   * Escape hatch: inline baked figures as base64 data directly in the
   * `codesuite-output` block instead of writing external files. Self-contained
   * (no extra files in the vault) at the cost of a larger note. Off by default —
   * external files are the no-bloat path. Plotly widgets are always inlined
   * regardless, as they have no static image form.
   */
  bakedOutputsInlineImages: boolean;
  /**
   * Last plugin version for which the one-time upgrade notice was shown.
   * Empty on a fresh install. Used to surface breaking-change notices once
   * to users upgrading across them; not user-facing.
   */
  lastNoticeVersion: string;
  /**
   * Last-used HTML/PDF export options. Seeds the per-export options modal so
   * the user's previous choices are remembered. Not edited in the settings tab.
   */
  exportWidthMode: "default" | "current" | "full";
  exportKeepCodeBlocksWhole: boolean;
  exportSinglePage: boolean;
  exportIncludeTitle: boolean;
}

export const DEFAULT_SETTINGS: CodePluginSettings = {
  theme: "gruvbox-dark-hard",
  autoTheme: false,
  darkAutoTheme: "gruvbox-dark-hard",
  lightAutoTheme: "github-light",
  codeFontSize: null,
  styleInlineCode: true,
  highlightInlineCode: true,
  showLineNumbers: true,
  showLanguageLabel: true,
  additionalPassthroughLanguages: "base\nd2\nvid",
  wrapCodeInReadingView: true,
  enableCodeBlockTab: true,
  codeBlockIndentation: "auto",
  enableExecution: true,
  staticBlocksByDefault: false,
  renderEmbeddedFiles: true,
  renderHtmlBlocks: false,
  htmlBlockPdfExport: false,
  htmlTemplating: false,
  collapseEmbeds: true,
  wideCodeBlocks: false,
  showClearSessionButton: true,
  executionTimeout: 30000,
  persistOutputs: false,
  savedOutputDays: 30,
  executionCwd: "vault",
  executionCwdCustom: "",
  pythonPath: "",
  useNoteVenv: false,
  matlabPythonPath: "",
  matlabSessionIdleTimeout: 10 * 60_000,
  nodePath: "",
  bashPath: "",
  zshPath: "",
  shPath: "",
  rPath: "",
  dotnetPath: "",
  wslMode: "auto",
  autoPrependPhpOpenTag: true,
  shellLogin: false,
  shellSourceFiles: "",
  extraEnv: "",
  envFilePath: "",
  inlineCollapsedByDefault: false,
  showFrontmatterVarsPanel: true,
  enableCodeFileView: true,
  codeImportsFolder: "CodeSuiteImports",
  sharedContext: true,
  interactivePlots: true,
  embedPlotlyJs: false,
  matplotlibStyle: "",
  experimentalTables: false,
  customThemes: [],
  bakedOutputs: false,
  bakedOutputsFolder: "CodeSuite/baked-outputs",
  bakedOutputsInlineImages: false,
  lastNoticeVersion: "",
  exportWidthMode: "current",
  exportKeepCodeBlocksWhole: true,
  exportSinglePage: false,
  exportIncludeTitle: false,
};

/** Normalize newline-separated fenced-code language names from settings. */
export function parsePassthroughLanguages(languages: string): string[] {
  return Array.from(new Set(
    languages
      .split("\n")
      .map((language) => language.trim().toLowerCase())
      .filter(Boolean)
  ));
}

/** Parse extra env string (KEY=VALUE per line) into Record */
export function parseExtraEnv(envStr: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of envStr.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      let val = trimmed.slice(eqIdx + 1).trim();
      // Strip surrounding single or double quotes (common when copy-pasting shell assignments)
      if (val.length >= 2 &&
          ((val.startsWith('"') && val.endsWith('"')) ||
           (val.startsWith("'") && val.endsWith("'")))) {
        val = val.slice(1, -1);
      }
      result[trimmed.slice(0, eqIdx).trim()] = val;
    }
  }
  return result;
}

/** Parse newline-separated shell source files from settings. */
export function parseShellSourceFiles(sourceFiles: string): string[] {
  const result: string[] = [];
  for (const line of sourceFiles.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    result.push(trimmed);
  }
  return result;
}

/**
 * Parse a `.env` file. Supports `KEY=value`, `export KEY=value`,
 * surrounding quotes, and `#` comments. Returns {} on read/parse failure.
 */
export function parseDotEnvFile(filePath: string): Record<string, string> {
  if (!filePath) return {};
  try {
    const fs = getFs();
    if (!fs.existsSync(filePath)) return {};
    const text = fs.readFileSync(filePath, "utf-8");
    const stripped = text
      .split("\n")
      .map((l) => l.replace(/^\s*export\s+/, ""))
      .join("\n");
    return parseExtraEnv(stripped);
  } catch {
    return {};
  }
}
