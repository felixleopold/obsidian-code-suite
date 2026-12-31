/**
 * Removes terminal escape sequences (colors, cursor movement, hyperlinks, window
 * titles) from program output. The output panel is plain text, so they would
 * otherwise show up as garbage such as `[33;1m` (#110).
 */

/* eslint-disable no-control-regex -- escape sequences start with a control character */
/** A complete CSI sequence, OSC sequence or shorter escape, in that order. */
const ESCAPE_SEQUENCE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b\n]*(?:\x07|\x1b\\)|[ -/]*[0-~])/g;
/**
 * A sequence cut off at the end of a chunk. The length limit keeps an OSC
 * sequence that is never terminated from holding back the rest of the output.
 */
const UNFINISHED_SEQUENCE = /\x1b(?:\[[0-?]*[ -/]*|\][^\x07\x1b\n]{0,4096}\x1b?|[ -/]*)$/;
/* eslint-enable no-control-regex */

/**
 * Returns a filter for one output stream. A sequence split across two chunks is
 * held back until the rest of it arrives.
 */
export function createAnsiStripper(): (chunk: string) => string {
  let unfinished = "";
  return (chunk) => {
    const text = unfinished + chunk;
    unfinished = UNFINISHED_SEQUENCE.exec(text)?.[0] ?? "";
    return text.slice(0, text.length - unfinished.length).replace(ESCAPE_SEQUENCE, "");
  };
}
