import { Decoration, ViewPlugin } from "@codemirror/view";
import { scanMarkdownCode } from "./markdown-code-context";
import type { DecorationSet, EditorView, ViewUpdate } from "@codemirror/view";
import type { Range, Text } from "@codemirror/state";

export interface InlineCodeToken {
  content: string;
  color?: string;
  fontStyle?: number;
}

export interface InlineCodeHighlighter {
  readonly revision?: number;
  resolveLanguage(raw: string): string;
  tokenize(code: string, lang: string, theme: string): InlineCodeToken[][] | null;
}

export interface InlineCodeOptions {
  highlighter: InlineCodeHighlighter;
  theme: string;
  styleInlineCode: boolean;
  highlightInlineCode: boolean;
}

export interface LanguageInlineCode {
  language: string;
  code: string;
  codeOffset: number;
}

export interface InlineCodeSpan {
  from: number;
  to: number;
  markerFrom: number;
  markerTo: number;
  text: string;
}

/** Range that receives the editor's inline-code box decoration. */
export function inlineCodeStyleRange(span: InlineCodeSpan): readonly [number, number] {
  return [span.from, span.to];
}

const PLAIN_TEXT_LANGUAGES = new Set(["text", "txt", "plaintext", "plain"]);

/** Parse CodeSuite's `{lang} code` form without deciding whether lang is known. */
export function parseLanguageInlineCode(text: string): LanguageInlineCode | null {
  const match = /^\{([^{}\s]+)\}[ \t]?/.exec(text);
  if (!match) return null;
  return {
    language: match[1].toLowerCase(),
    code: text.slice(match[0].length),
    codeOffset: match[0].length,
  };
}

function resolveInlineLanguage(
  parsed: LanguageInlineCode,
  highlighter: InlineCodeHighlighter,
): string | null {
  const resolved = highlighter.resolveLanguage(parsed.language);
  if (resolved !== "text" || PLAIN_TEXT_LANGUAGES.has(parsed.language)) return resolved;
  return null;
}

function applyTokenStyle(el: HTMLElement, token: InlineCodeToken): void {
  const styles: Record<string, string> = {};
  if (token.color) styles.color = token.color;
  if (token.fontStyle) {
    if (token.fontStyle & 1) styles["font-style"] = "italic";
    if (token.fontStyle & 2) styles["font-weight"] = "bold";
    if (token.fontStyle & 4) styles["text-decoration"] = "underline";
  }
  el.setCssProps(styles);
}

/** Style ordinary inline code and highlight recognized `{lang}` spans in reading view. */
export function processInlineCode(root: HTMLElement, options: InlineCodeOptions): void {
  for (const codeEl of Array.from(root.querySelectorAll<HTMLElement>("code"))) {
    if (codeEl.closest("pre")) continue;
    if (options.styleInlineCode) codeEl.addClass("ocode-inline-code");
    if (codeEl.hasClass("ocode-var-ref")) continue;
    if (!options.highlightInlineCode || codeEl.hasAttribute("data-ocode-inline-language")) continue;

    const parsed = parseLanguageInlineCode(codeEl.textContent ?? "");
    if (!parsed) continue;
    const language = resolveInlineLanguage(parsed, options.highlighter);
    if (!language) continue;
    const tokenLines = options.highlighter.tokenize(parsed.code, language, options.theme);
    if (!tokenLines) continue;

    codeEl.textContent = "";
    codeEl.addClass("ocode-inline-code-highlighted");
    codeEl.setAttribute("data-ocode-inline-language", language);
    tokenLines.forEach((line, lineIndex) => {
      if (lineIndex > 0) codeEl.appendText("\n");
      for (const token of line) {
        const span = codeEl.createSpan();
        span.textContent = token.content;
        applyTokenStyle(span, token);
      }
    });
  }
}

function isEscaped(line: string, position: number): boolean {
  let slashes = 0;
  for (let index = position - 1; index >= 0 && line[index] === "\\"; index--) slashes++;
  return slashes % 2 === 1;
}

function appendLineSpans(spans: InlineCodeSpan[], line: string, lineFrom: number): void {
  let cursor = 0;
  while (cursor < line.length) {
    const opening = line.indexOf("`", cursor);
    if (opening === -1) break;
    if (isEscaped(line, opening)) {
      cursor = opening + 1;
      continue;
    }
    let markerLength = 1;
    while (line[opening + markerLength] === "`") markerLength++;

    let closing = opening + markerLength;
    while ((closing = line.indexOf("`", closing)) !== -1) {
      let closingLength = 1;
      while (line[closing + closingLength] === "`") closingLength++;
      // Backslashes inside the span are literal and cannot escape this.
      if (closingLength === markerLength) break;
      closing += closingLength;
    }
    if (closing === -1) {
      cursor = opening + markerLength;
      continue;
    }

    const from = lineFrom + opening + markerLength;
    const to = lineFrom + closing;
    spans.push({
      from,
      to,
      markerFrom: lineFrom + opening,
      markerTo: lineFrom + closing + markerLength,
      text: line.slice(opening + markerLength, closing),
    });
    cursor = closing + markerLength;
  }
}

/** Find single-line Markdown code spans outside fenced code blocks. */
export function scanInlineCodeSpans(source: string): InlineCodeSpan[] {
  const spans: InlineCodeSpan[] = [];
  const { codeLines } = scanMarkdownCode(source);
  let lineNumber = 0;
  let lineFrom = 0;

  while (lineFrom <= source.length) {
    const newline = source.indexOf("\n", lineFrom);
    const lineTo = newline === -1 ? source.length : newline;
    const line = source.slice(lineFrom, lineTo);
    lineNumber++;

    if (!codeLines.has(lineNumber)) {
      appendLineSpans(spans, line, lineFrom);
    }

    if (newline === -1) break;
    lineFrom = newline + 1;
  }
  return spans;
}

// Inline spans cannot cross lines. Parse the Markdown container context only
// if a visible line could actually contain a span; share it across scrolls.
const codeLineCache = new WeakMap<Text, Set<number>>();
function visibleInlineSpans(view: EditorView): InlineCodeSpan[] {
  const doc = view.state.doc;
  let codeLines = codeLineCache.get(doc);
  let lastLine = 0;
  const spans: InlineCodeSpan[] = [];
  for (const { from, to } of view.visibleRanges) {
    const end = doc.lineAt(to).number;
    for (let n = Math.max(lastLine + 1, doc.lineAt(from).number); n <= end; n++) {
      const line = doc.line(n);
      if (!line.text.includes("`")) continue;
      const before = spans.length;
      appendLineSpans(spans, line.text, line.from);
      if (spans.length === before) continue;
      if (!codeLines) {
        codeLines = scanMarkdownCode(doc.toString()).codeLines;
        codeLineCache.set(doc, codeLines);
      }
      if (codeLines.has(n)) spans.length = before;
    }
    lastLine = end;
  }
  return spans;
}

function tokenStyle(token: InlineCodeToken): string | null {
  if (!token.color) return null;
  let style = `color: ${token.color} !important`;
  if (token.fontStyle) {
    if (token.fontStyle & 1) style += "; font-style: italic";
    if (token.fontStyle & 2) style += "; font-weight: bold";
    if (token.fontStyle & 4) style += "; text-decoration: underline";
  }
  return style;
}

/** Build editor decorations for enhanced inline styling and `{lang}` token colors. */
export function buildInlineCodeEditorExtension(getOptions: () => InlineCodeOptions) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private lastSignature: string;
      private highlighter: InlineCodeHighlighter;

      constructor(view: EditorView) {
        const options = getOptions();
        this.highlighter = options.highlighter;
        this.lastSignature = this.signature(options);
        this.decorations = this.buildDecorations(view, options);
      }

      update(update: ViewUpdate): void {
        const options = getOptions();
        const signature = this.signature(options);
        if (update.docChanged || update.viewportChanged || signature !== this.lastSignature || options.highlighter !== this.highlighter) {
          this.highlighter = options.highlighter;
          this.lastSignature = signature;
          this.decorations = this.buildDecorations(update.view, options);
        }
      }

      private signature(options: InlineCodeOptions): string {
        return `${options.highlighter.revision}|${options.theme}|${options.styleInlineCode}|${options.highlightInlineCode}`;
      }

      private buildDecorations(view: EditorView, options: InlineCodeOptions): DecorationSet {
        const decorations: Range<Decoration>[] = [];
        if (!options.styleInlineCode && !options.highlightInlineCode) return Decoration.none;
        for (const span of visibleInlineSpans(view)) {
          if (options.styleInlineCode && span.markerFrom < span.markerTo) {
            const [from, to] = inlineCodeStyleRange(span);
            decorations.push(
              Decoration.mark({ class: "ocode-inline-code" }).range(from, to),
            );
          }
          if (!options.highlightInlineCode) continue;

          const parsed = parseLanguageInlineCode(span.text);
          if (!parsed) continue;
          const language = resolveInlineLanguage(parsed, options.highlighter);
          if (!language) continue;
          const tokens = options.highlighter.tokenize(parsed.code, language, options.theme)?.[0];
          if (!tokens) continue;

          let offset = span.from + parsed.codeOffset;
          for (const token of tokens) {
            const tokenFrom = offset;
            const tokenTo = tokenFrom + token.content.length;
            const style = tokenStyle(token);
            if (style && tokenFrom < tokenTo && tokenTo <= span.to) {
              decorations.push(Decoration.mark({ attributes: { style } }).range(tokenFrom, tokenTo));
            }
            offset = tokenTo;
          }
        }
        return Decoration.set(decorations, true);
      }
    },
    { decorations: (value) => value.decorations },
  );
}
