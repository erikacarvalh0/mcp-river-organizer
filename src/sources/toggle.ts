import { parseList } from "./parse.js";

const CHECKBOX_ITEM = /^([ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])(\])/;

export type ToggleError = "line_changed" | "not_checkbox";

export interface ToggleTarget {
  id: string;
  /** 1-based line of the task in `content`. */
  line: number;
}

/**
 * Checks or unchecks one task's box in Markdown, leaving every other byte as
 * it was (SPEC §4.3). It first re-parses `content` to make sure `line` still
 * holds that task, and never guesses when it doesn't.
 */
export function toggleCheckbox(
  content: string,
  target: ToggleTarget,
  done: boolean,
  sourceId: string,
  cycleStart: string,
): { content: string } | { error: ToggleError } {
  const found = safeParse(content, sourceId, cycleStart).find((task) => task.id === target.id);
  if (!found || found.line !== target.line) return { error: "line_changed" };

  // Odd entries are the line breaks, kept as they were (\n, \r\n or \r).
  const parts = content.split(/(\r\n|\r|\n)/);
  const index = (target.line - 1) * 2;
  const line = parts[index];
  const match = line === undefined ? null : CHECKBOX_ITEM.exec(line);
  if (!line || !match) return { error: "not_checkbox" };

  parts[index] = `${match[1]}${done ? "x" : " "}${match[3]}${line.slice(match[0].length)}`;
  return { content: parts.join("") };
}

function safeParse(content: string, sourceId: string, cycleStart: string) {
  try {
    return parseList(content, sourceId, cycleStart).tasks;
  } catch {
    return [];
  }
}
