const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Emoji and East Asian wide characters take two terminal cells.
const WIDE =
  /\p{Extended_Pictographic}|[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u;

/** Terminal cells a string takes: one per grapheme, two for emoji and wide characters. */
export function displayWidth(text: string): number {
  let width = 0;
  for (const { segment } of segmenter.segment(text)) width += WIDE.test(segment) ? 2 : 1;
  return width;
}

/** Cuts `text` to at most `max` cells, ending with `…` when something was cut. */
export function truncate(text: string, max: number): string {
  if (displayWidth(text) <= max) return text;
  let out = "";
  let width = 0;
  for (const { segment } of segmenter.segment(text)) {
    const cell = WIDE.test(segment) ? 2 : 1;
    if (width + cell > max - 1) break;
    out += segment;
    width += cell;
  }
  return `${out}…`;
}

/** Pads `text` with spaces on the right to `width` cells. */
export function padEnd(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - displayWidth(text)));
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001B]*(?:\u0007|\u001B\\)|[@-Z\\-_])/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]+/g;

/**
 * Makes third-party text (task names from a source) safe to print on one line:
 * removes ANSI escapes, control and bidi-override characters, and collapses
 * whitespace.
 */
export function cleanText(text: string): string {
  return text.replace(ANSI, "").replace(CONTROL, " ").replace(/\s+/g, " ").trim();
}
