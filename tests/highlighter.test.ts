import assert from "node:assert/strict";
import test from "node:test";
import { Highlighter, customThemeId, parseJsonc } from "../src/highlighter";

test("parseJsonc handles BOM, comments, trailing commas, and strings containing comment tokens", () => {
  const raw = `\uFEFF{
    // single-line comment
    "name": "My Theme",
    "url": "https://vscodethemes.com/*keep*/",
    "escaped": "quote \\" // not a comment",
    /* block
       comment */
    "colors": {
      "editor.background": "#123456",
    },
    "tokenColors": [
      { "scope": ["comment",], "settings": { "foreground": "#abcdef", }, },
    ],
  }`;
  const parsed = parseJsonc(raw) as Record<string, unknown>;
  assert.equal(parsed.name, "My Theme");
  assert.equal(parsed.url, "https://vscodethemes.com/*keep*/");
  assert.equal(parsed.escaped, 'quote " // not a comment');
  assert.deepEqual(parsed.colors, { "editor.background": "#123456" });
});

test("parseJsonc rejects invalid JSON such as empty or double commas and unterminated comments", () => {
  assert.throws(() => parseJsonc("[,]"), SyntaxError);
  assert.throws(() => parseJsonc("[1,,]"), SyntaxError);
  assert.throws(() => parseJsonc("{ /* unterminated }"), SyntaxError);
});

test("Highlighter loads a custom JSONC VS Code theme with spaces/capitals in its name", async () => {
  const hl = new Highlighter();
  await hl.init();
  try {
    const json = `{
      // Exported VS Code theme
      "name": "Solar Custom Pro",
      "type": "dark",
      "colors": {
        "editor.background": "#112233",
        "editor.foreground": "#ddeeff",
      },
      "tokenColors": [
        {
          "scope": "keyword",
          "settings": { "foreground": "#ff5577" },
        },
      ],
    }`;

    const id = await hl.loadCustomTheme({ name: "Solar Custom Pro", json });
    assert.equal(id, customThemeId("Solar Custom Pro"));
    assert.equal(id, "solar-custom-pro");
    assert.equal(hl.isThemeLoaded(id), true);
    assert.equal(hl.getThemeBg(id)?.toLowerCase(), "#112233");
    assert.equal(hl.getThemeFg(id)?.toLowerCase(), "#ddeeff");

    const html = hl.highlight("return 1;", "js", id);
    assert.ok(html, "expected highlighted HTML");
    assert.match(html, /#112233/i);
    assert.match(html, /#ff5577/i);

    const tokens = hl.tokenize("return 1;", "js", id);
    assert.ok(tokens && tokens.length === 1);
    assert.equal(tokens[0][0].color?.toLowerCase(), "#ff5577");

    // Non-theme JSON objects are rejected cleanly
    assert.equal(await hl.loadCustomTheme({ name: "Not A Theme", json: '{"hello":"world"}' }), null);
  } finally {
    hl.dispose();
  }
});
