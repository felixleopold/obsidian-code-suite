import assert from "node:assert/strict";
import test from "node:test";
import { Compartment, EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import type { DecorationSet, EditorView, ViewUpdate, PluginValue, ViewPlugin } from "@codemirror/view";
import { fencedHighlightExtension, scanFencedBlocks, widgetReplacements } from "../src/editor-fences";
import { buildInlineCodeEditorExtension, scanInlineCodeSpans } from "../src/inline-code";
import { Highlighter } from "../src/highlighter";
import { editorWorkload } from "./editor-workload";

// Exercise the production view-plugin lifecycle with real CM state, changes
// and range sets. Only the viewport (normally measured from DOM) is supplied.
function editor<T extends PluginValue & { decorations: DecorationSet }>(
  extension: ViewPlugin<T>, initial: EditorState, initialRanges?: { from: number; to: number }[],
) {
  const view = { state: initial, visibleRanges: initialRanges ?? [{ from: 0, to: initial.doc.length }] };
  const create = () => (extension as unknown as { create(view: EditorView): T }).create(view as unknown as EditorView);
  const plugin = create();
  function update(spec: TransactionSpec = {}, ranges?: typeof view.visibleRanges) {
    const startState = view.state;
    const tr = startState.update(spec);
    view.state = tr.state;
    view.visibleRanges = ranges ?? [{ from: 0, to: tr.newDoc.length }];
    plugin.update!({ view, startState, state: tr.state, transactions: [tr], changes: tr.changes,
      docChanged: tr.docChanged, viewportChanged: true } as unknown as ViewUpdate);
    return tr;
  }
  function snapshot(decos: DecorationSet) {
    const rows = [];
    for (let i = decos.iter(); i.value; i.next()) rows.push([i.from, i.to, i.value.spec.attributes]);
    return rows;
  }
  return { view, plugin, update, check: () => assert.deepEqual(snapshot(plugin.decorations), snapshot(create().decorations)) };
}

function options() {
  let calls = 0;
  const highlighter = {
    revision: 0,
    resolveLanguage: (lang: string) => lang,
    tokenize: (source: string, lang: string, theme: string) => {
      calls++;
      return source.split("\n").map((content, i) => [{ content, color: theme + lang + i }]);
    },
  };
  return { config: { highlighter, theme: "dark", lineNumbers: true }, calls: () => calls };
}

test("prose edits map visible marks, and covered or offscreen fences do no Shiki work", () => {
  const { doc } = editorWorkload();
  const state = EditorState.create({ doc });
  const blocks = scanFencedBlocks(state.doc);
  const compartment = new Compartment();
  const covered = Decoration.set([Decoration.replace({ block: true }).range(blocks[0].openFrom, blocks[0].closeTo)]);
  const lp = EditorState.create({ doc: state.doc, extensions: compartment.of(widgetReplacements.of(covered)) });
  const { config, calls } = options();
  const ext = fencedHighlightExtension(() => config);
  const visible = [{ from: 0, to: blocks[1].closeTo }];
  const e = editor(ext, lp, visible);
  assert.equal(calls(), 1);
  const source = editor(ext, state, visible);
  assert.equal(calls(), 3);
  for (let n = 0; n < 8; n++) {
    source.update({ changes: { from: 1, insert: "x" } }, [{ from: 0, to: visible[0].to + n + 1 }]);
  }
  assert.equal(calls(), 3);
  const savedMarks = source.plugin.decorations;
  e.update({ effects: compartment.reconfigure([]) }, visible);
  assert.equal(calls(), 4);
  e.update({ effects: compartment.reconfigure(widgetReplacements.of(covered)) }, visible);
  assert.equal(calls(), 4);
  assert.equal(source.plugin.decorations, savedMarks);
  source.update({}, [{ from: blocks[100].openFrom + 8, to: blocks[100].closeTo + 8 }]);
  assert.equal(calls(), 5);
  source.check();
  e.check();
});

test("incremental marks equal a fresh build across duplicate blocks, fence edits, undo and redo", () => {
  const fence = "~~~js {1} linenos\n/* a\nb */\n~~~";
  const { config, calls } = options();
  const e = editor(fencedHighlightExtension(() => config), EditorState.create({ doc: "p\n" + fence + "\n" + fence }));
  assert.equal(calls(), 2);
  const first = e.view.state.doc.line(3);
  const edit = e.update({ changes: { from: first.from, to: first.to, insert: "/* edited\ncontinued" } });
  assert.equal(calls(), 3);
  e.check();
  e.update({ changes: edit.changes.invert(edit.startState.doc) }); e.check();
  e.update({ changes: edit.changes }); e.check();
  const open = e.view.state.doc.line(2);
  e.update({ changes: { from: open.from, to: open.to, insert: "   ~~~python nonum" } }); e.check();
  const close = scanFencedBlocks(e.view.state.doc)[0].closeTo;
  const erase = e.update({ changes: { from: close - 3, to: close, insert: "" } }); e.check();
  e.update({ changes: erase.changes.invert(erase.startState.doc) }); e.check();
  e.update({ changes: [{ from: 0, insert: fence + "\n" }, { from: e.view.state.doc.length, insert: "\n~~~" }] }); e.check();
  config.theme = "light"; e.update(); e.check();
  config.lineNumbers = false; e.update(); e.check();
  const before = calls();
  config.highlighter.revision++; e.update();
  assert.ok(calls() > before);
});

test("inline marks match the Markdown span scanner in a split viewport", () => {
  const highlighter = options().config.highlighter;
  const ext = buildInlineCodeEditorExtension(() => ({
    highlighter, theme: "dark", styleInlineCode: true, highlightInlineCode: false,
  }));
  const doc = ["outside `a`", "> ~~~js", "> `hidden`", "> ~~~", "last `b` and `c`"].join("\n");
  const last = doc.lastIndexOf("last");
  const e = editor(ext, EditorState.create({ doc }), [{ from: last, to: last + 7 }, { from: last + 9, to: doc.length }]);
  const positions = [];
  for (let i = e.plugin.decorations.iter(); i.value; i.next()) positions.push([i.from, i.to]);
  assert.deepEqual(positions, scanInlineCodeSpans(doc).filter(span => span.from > last).map(span => [span.from, span.to]));
  e.update({}, [{ from: doc.indexOf("hidden"), to: doc.indexOf("hidden") + 5 }]);
  assert.equal(e.plugin.decorations.size, 0);
});

test("Shiki caches exact multiline input and invalidates on theme and engine changes", async () => {
  const h = new Highlighter();
  const source = "/* first\nsecond */\nconst words = 'café';";
  await h.init();
  try {
    const base = h.tokenize(source, "javascript", "github-dark");
    assert.ok(base && base[1].some(token => token.color));
    assert.equal(h.tokenize(source, "javascript", "github-dark"), base);
    assert.notEqual(h.tokenize(source + " ", "javascript", "github-dark"), base);
    assert.notEqual(h.tokenize(source, "python", "github-dark"), base);
    assert.notEqual(h.tokenize(source, "javascript", "github-light"), base);
    const custom = { name: "bench-theme", json: JSON.stringify({ name: "bench-theme", type: "dark", settings: [] }) };
    h.loadCustomTheme(custom);
    const first = h.tokenize(source, "javascript", custom.name);
    h.loadCustomTheme(custom);
    assert.notEqual(h.tokenize(source, "javascript", custom.name), first);
    h.dispose();
    assert.equal(h.tokenize(source, "javascript", "github-dark"), null);
    await h.init();
    assert.notEqual(h.tokenize(source, "javascript", "github-dark"), base);
  } finally { h.dispose(); }
});
