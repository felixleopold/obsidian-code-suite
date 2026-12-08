import { Facet } from "@codemirror/state";
import type { ChangeSet, Range, Text } from "@codemirror/state";
import { Decoration, ViewPlugin } from "@codemirror/view";
import type { DecorationSet, EditorView, ViewUpdate } from "@codemirror/view";
import { fenceLanguage, lineHighlightClass, parseBlockOptions } from "./block-options";
import type { Highlighter } from "./highlighter";

// Use the actual replacements. Passthrough languages, a missing note path and
// a selection touching a fence can all leave source exposed in Live Preview.
export const widgetReplacements = Facet.define<DecorationSet, DecorationSet>({
  combine: (sets) => sets[0] ?? Decoration.none,
});

/**
 * Strip an opening fence's indentation from one of its content lines. Mirrors
 * CommonMark, which removes up to the fence's indent from each line: an exact
 * prefix match is removed whole; otherwise leading whitespace is consumed up
 * to the indent's length (tolerating tab/space mixes).
 */
export function stripFenceIndent(line: string, indent: string): string {
  if (!indent) return line;
  if (line.startsWith(indent)) return line.slice(indent.length);
  let i = 0;
  while (i < indent.length && i < line.length && (line[i] === " " || line[i] === "\t")) i++;
  return line.slice(i);
}

/** A fenced code block located in an editor document, with absolute positions. */
interface FencedBlock {
  /** Raw language token from the opening fence info string (may be ""). */
  lang: string;
  /** Full opening fence info string (everything after the backticks, trimmed). */
  info: string;
  /** Leading whitespace before the opening fence (list-nested blocks). */
  indent: string;
  /** Doc position of the start of the opening fence line. */
  openFrom: number;
  /** Doc position of the end of the closing fence line. */
  closeTo: number;
  /** Inner (non-fence) lines with their absolute start positions. */
  innerLines: { text: string; from: number }[];
  /** Inner lines joined with newlines. */
  code: string;
}

const fenceCache = new WeakMap<Text, FencedBlock[]>();

/**
 * Walk an editor document and return every closed fenced code block with
 * absolute positions covering the fence lines. Shared by the Shiki token-color
 * extension and the Live Preview block-widget extension so both agree on block
 * boundaries. Unclosed blocks are skipped so they stay editable.
 */
export function scanFencedBlocks(doc: Text): FencedBlock[] {
  const cached = fenceCache.get(doc);
  if (cached) return cached;
  const blocks: FencedBlock[] = [];
  let inBlock = false;
  let fence = "";
  let lang = "";
  let info = "";
  let indent = "";
  let openFrom = 0;
  let innerLines: { text: string; from: number }[] = [];
  let nextFrom = 0;
  for (const text of doc.iterLines()) {
    const from = nextFrom;
    nextFrom += text.length + 1;
    const trimmed = text.trimStart();
    const marker = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
    if (!inBlock && marker && !(marker[1][0] === "`" && marker[2].includes("`"))) {
      inBlock = true;
      fence = marker[1];
      info = marker[2].trim();
      lang = fenceLanguage(info);
      indent = text.slice(0, text.length - trimmed.length);
      openFrom = from;
      innerLines = [];
    } else if (inBlock && marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
      blocks.push({
        lang,
        info,
        indent,
        openFrom,
        closeTo: from + text.length,
        innerLines,
        code: innerLines.map((l) => l.text).join("\n"),
      });
      inBlock = false;
      lang = "";
      info = "";
      indent = "";
      innerLines = [];
    } else if (inBlock) {
      innerLines.push({ text, from });
    }
  }
  fenceCache.set(doc, blocks);
  return blocks;
}

interface HighlightOptions {
  highlighter: Pick<Highlighter, "resolveLanguage" | "tokenize" | "revision">;
  theme: string;
  lineNumbers: boolean;
}

function decorate(block: FencedBlock, { highlighter, theme, lineNumbers }: HighlightOptions, decorations: Range<Decoration>[]) {
  const options = parseBlockOptions(block.info);
  for (let lineIdx = 0; lineIdx < block.innerLines.length; lineIdx++) {
    const lineClass = lineHighlightClass(options, lineIdx + 1, stripFenceIndent(block.innerLines[lineIdx].text, block.indent), block.lang);
    decorations.push(Decoration.line({
      attributes: {
        "data-ocode-line-number": String(lineIdx + 1),
        class: [lineClass, (options.showLineNumbers ?? lineNumbers) ? "ocode-numbered-line" : ""].filter(Boolean).join(" "),
      },
    }).range(block.innerLines[lineIdx].from));
  }
  if (!block.lang) return;
  const lang = highlighter.resolveLanguage(block.lang);
  const code = block.code;

  const tokens = highlighter.tokenize(code, lang, theme);
  if (!tokens) return;

  for (let lineIdx = 0; lineIdx < block.innerLines.length; lineIdx++) {
    const codeLine = block.innerLines[lineIdx];

    const lineTokens = tokens[lineIdx] ?? [];
    let offset = codeLine.from;

    for (const token of lineTokens) {
      const tokenFrom = offset;
      const tokenTo = offset + token.content.length;

      if (token.color && tokenFrom < tokenTo && tokenTo <= codeLine.from + codeLine.text.length) {
        let style = `color: ${token.color} !important`;
        if (token.fontStyle) {
          if (token.fontStyle & 1) style += "; font-style: italic";
          if (token.fontStyle & 2) style += "; font-weight: bold";
          if (token.fontStyle & 4) style += "; text-decoration: underline";
        }
        decorations.push(
          Decoration.mark({ attributes: { style } }).range(tokenFrom, tokenTo)
        );
      }

      offset = tokenTo;
    }
  }
}

function visibleBlocks(view: EditorView): FencedBlock[] {
  const blocks = scanFencedBlocks(view.state.doc);
  const widgets = view.state.facet(widgetReplacements);
  const result: FencedBlock[] = [];
  let i = 0;
  for (const range of view.visibleRanges) {
    while (i < blocks.length && blocks[i].closeTo <= range.from) i++;
    while (i < blocks.length && blocks[i].openFrom < range.to) {
      const block = blocks[i++];
      if (!block.innerLines.length) continue;
      const widget = widgets.iter(block.openFrom);
      if (widget.value && widget.from === block.openFrom && widget.to === block.closeTo) continue;
      result.push(block);
    }
  }
  return result;
}

export function fencedHighlightExtension(getOptions: () => HighlightOptions) {
  return ViewPlugin.fromClass(class {
    decorations = Decoration.none;
    private blocks: FencedBlock[] = [];
    private options: HighlightOptions;
    private revision: number;

    constructor(view: EditorView) {
      this.options = { ...getOptions() };
      this.revision = this.options.highlighter.revision;
      this.rebuild(view);
    }

    update(update: ViewUpdate): void {
      const options = getOptions();
      const restyle = options.highlighter !== this.options.highlighter ||
        options.highlighter.revision !== this.revision || options.theme !== this.options.theme ||
        options.lineNumbers !== this.options.lineNumbers;
      this.options = { ...options };
      this.revision = options.highlighter.revision;
      if (restyle || update.docChanged || update.viewportChanged ||
          update.startState.facet(widgetReplacements) !== update.state.facet(widgetReplacements)) {
        this.rebuild(update.view, update.changes, restyle);
      }
    }

    private rebuild(view: EditorView, changes?: ChangeSet, restyle = false): void {
      const next = visibleBlocks(view);
      // A prose edit can move every fence without changing any of its marks.
      // Match occurrences by mapped position, including duplicates, and check
      // both ends against the new scan in case an earlier edit re-paired fences.
      const previous = new Map<number, FencedBlock>();
      if (!restyle && changes) {
        for (const block of this.blocks) {
          if (!changes.touchesRange(block.openFrom, block.closeTo)) {
            previous.set(changes.mapPos(block.openFrom), block);
          }
        }
      }
      const kept = new Set<FencedBlock>();
      const add: Range<Decoration>[] = [];
      for (const block of next) {
        const old = previous.get(block.openFrom);
        if (old && changes && changes.mapPos(old.closeTo) === block.closeTo) kept.add(old);
        else decorate(block, this.options, add);
      }
      let marks = this.decorations;
      if (!kept.size) marks = Decoration.none;
      else if (kept.size !== this.blocks.length) {
        for (const old of this.blocks) {
          if (!kept.has(old)) marks = marks.update({
            filterFrom: old.openFrom, filterTo: old.closeTo, filter: () => false,
          });
        }
      }
      if (changes && !changes.empty) marks = marks.map(changes);
      this.decorations = add.length ? marks.update({ add, sort: true }) : marks;
      this.blocks = next;
    }
  }, { decorations: (plugin) => plugin.decorations });
}
