// From the repository root:
// npx --no-install esbuild scripts/bench-editor.js --bundle --platform=node --format=cjs --alias:obsidian=./tests/obsidian-stub.ts --loader:.py=text --outfile=dist/bench-editor.cjs
// node dist/bench-editor.cjs
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { EditorState } from "@codemirror/state";
import { editorInfoField, editorLivePreviewField } from "obsidian";
import CodeSuite from "../src/main";
import { buildInlineCodeEditorExtension } from "../src/inline-code";

import { editorWorkload } from "../tests/editor-workload";

const { doc, count } = editorWorkload();
if (process.argv[2]) writeFileSync(process.argv[2], doc);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

async function measure(lp) {
  const plugin = new CodeSuite();
  plugin.app = { vault: { getAbstractFileByPath: () => null } };
  await plugin.highlighter.init();
  let calls = 0;
  const tokenize = plugin.highlighter.tokenize.bind(plugin.highlighter);
  plugin.highlighter.tokenize = (...args) => { calls++; return tokenize(...args); };
  const mode = editorLivePreviewField.init(() => lp);
  let state = EditorState.create({ doc, extensions: [mode, editorInfoField, plugin.buildBlockWidgetExtension()] });
  const shiki = plugin.buildShikiEditorExtension();
  const inline = buildInlineCodeEditorExtension(() => ({ ...plugin.settings, highlighter: plugin.highlighter }));
  // Feed the view plugins the visible source intervals of an 80-line viewport.
  // CodeMirror's block replacements omit their interiors in Live Preview.
  const view = { state, visibleRanges: [] };
  function viewport() {
    const to = view.state.doc.line(80).to;
    if (!lp) return [{ from: 0, to }];
    const lines = view.state.doc;
    const ranges = [];
    let start = 0;
    for (let n = 1; n <= 80; n++) {
      if (!/^~~~\w/.test(lines.line(n).text)) continue;
      ranges.push({ from: start, to: lines.line(n).from });
      while (++n <= lines.lines && lines.line(n).text !== "~~~") {}
      start = lines.line(n).to;
    }
    if (start < to) ranges.push({ from: start, to });
    return ranges;
  }
  view.visibleRanges = viewport();
  const marks = shiki.create(view), spans = inline.create(view);
  const rows = [];
  for (let i = 0; i < 9; i++) {
    const previous = state;
    calls = 0;
    const start = performance.now();
    const tr = state.update({ changes: { from: 2, insert: "x" }, selection: { anchor: 3 } });
    state = tr.state;
    const widgetsDone = performance.now();
    view.state = state;
    view.visibleRanges = viewport();
    const update = { view, startState: previous, state, changes: tr.changes, transactions: [tr], docChanged: true, viewportChanged: true };
    const markStart = performance.now();
    marks.update(update);
    const marksDone = performance.now();
    spans.update(update);
    const done = performance.now();
    if (i >= 2) rows.push([calls, widgetsDone - start, marksDone - markStart, done - marksDone, done - markStart + widgetsDone - start]);
  }
  console.log(lp ? "Live Preview" : "Source Mode", ["tokenize calls", "state/widgets ms", "fence decorations ms", "inline decorations ms", "total ms"]
    .map((key, col) => key + "=" + median(rows.map(row => row[col])).toFixed(2)).join(", "));
  plugin.highlighter.dispose();
}
console.log(doc.length, "UTF-16 units,", count, "fences; 2 warmups + 7 measured prose edits");
measure(true).then(() => measure(false)).catch(error => { console.error(error); process.exitCode = 1; });
