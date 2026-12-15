import { createHash } from "node:crypto";
import type { ParseResult, ParseWarning, Priority, Task } from "./types.js";

/** Project for tasks that come before any project heading. Part of task ids: do not rename. */
export const INBOX_PROJECT = "Inbox";

/** The content has no task at all, so River can't use it as a source. */
export class ListParseError extends Error {
  readonly code = "no_list_found";

  constructor() {
    super("No list items found: a source needs at least one list of tasks.");
    this.name = "ListParseError";
  }
}

const FENCE = /^ {0,3}(```|~~~)/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const LIST_ITEM = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
const CHECKBOX = /^\[([ xX])\](?:[ \t]+(.*))?$/;

const HEADING_COUNT = /\s*\(\s*\d+\s*\/\s*\d+\s*\)\s*$/;
const HEADING_NUMBER = /^\d+[.)]\s+/;
const HEADING_PRIORITY = /\s+[—–-]\s+([\p{L}]+)\s*$/u;

const PRIORITY_MARKER = /(^|\s)!([1-3])(?=\s|$)/;
const ISO_DUE = /(^|\s)due:(\S+)/i;
const DAY_MONTH_DUE = /\(\s*(?:até|ate|until)\s+([^)]*?)\s*\)/i;

/**
 * Priority words a heading may end with. `null` marks a word River knows but
 * that sets no priority: it is still taken off the name, so changing a
 * group's priority never changes its tasks' ids.
 */
const PRIORITY_WORDS: Record<string, Priority | null> = {
  urgente: 1,
  urgent: 1,
  alta: 2,
  high: 2,
  media: 3,
  medium: 3,
  baixa: null,
  low: null,
};

/** `due` and `priority` set by a heading, inherited by the tasks under it. */
interface Inherited {
  priority?: Priority;
  due?: string;
}

interface Heading extends Inherited {
  level: number;
  name: string;
  line: number;
}

interface Line {
  number: number;
  text: string;
}

/**
 * Parses Markdown into tasks (SPEC §4.2). Headings give the project and group,
 * list items give the tasks, and markers give priority and due dates.
 *
 * @param cycleStart YYYY-MM-DD; a `DD/MM` due date is the occurrence closest to it.
 * @throws ListParseError when the content has no task.
 */
export function parseList(markdown: string, sourceId: string, cycleStart: string): ParseResult {
  const warnings: ParseWarning[] = [];
  const lines = contentLines(markdown);
  const headings = lines.flatMap((line) => {
    const heading = parseHeading(line, cycleStart, warnings);
    return heading ? [heading] : [];
  });
  const firstLine = lines.find((line) => line.text.trim() !== "")?.number;
  const { projectLevel, groupLevel, titleLine } = headingLevels(headings, firstLine);
  const checkboxMode = lines.some((line) => {
    const item = LIST_ITEM.exec(line.text);
    return item !== null && CHECKBOX.test(item[2] ?? "");
  });

  const tasks: Task[] = [];
  const seen = new Map<string, number>();
  let project: Heading | undefined;
  let group: Heading | undefined;
  let current: { task: Task; indent: number; notes: string[] } | undefined;

  const closeCurrent = () => {
    if (current && current.notes.length > 0) current.task.notes = current.notes.join("\n");
    current = undefined;
  };

  const headingsByLine = new Map(headings.map((h) => [h.line, h]));

  for (const line of lines) {
    const heading = headingsByLine.get(line.number);
    if (heading) {
      closeCurrent();
      if (heading.line === titleLine) continue;
      if (heading.level === projectLevel) {
        project = heading;
        group = undefined;
      } else if (heading.level === groupLevel && project) {
        group = heading;
      }
      continue;
    }

    const item = LIST_ITEM.exec(line.text);
    if (item) {
      closeCurrent();
      const indent = indentWidth(item[1] ?? "");
      const body = item[2] ?? "";
      const checkbox = CHECKBOX.exec(body);
      if (checkboxMode && !checkbox) continue;

      const raw = checkbox ? (checkbox[2] ?? "") : body;
      const markers = readTaskMarkers(raw, line.number, cycleStart, warnings);
      if (markers.text === "") {
        warnings.push({ code: "empty_task", line: line.number, text: line.text.trim() });
        continue;
      }

      const projectName = project?.name ?? INBOX_PROJECT;
      const groupName = group?.name;
      const baseId = `${sourceId}:${taskHash(projectName, groupName, markers.text)}`;
      const count = (seen.get(baseId) ?? 0) + 1;
      seen.set(baseId, count);

      const task: Task = {
        id: count === 1 ? baseId : `${baseId}#${count}`,
        sourceId,
        project: projectName,
        text: markers.text,
        done: checkbox ? checkbox[1] !== " " : false,
        line: line.number,
      };
      if (groupName !== undefined) task.group = groupName;
      const priority = markers.priority ?? group?.priority ?? project?.priority;
      if (priority !== undefined) task.priority = priority;
      const due = markers.due ?? group?.due ?? project?.due;
      if (due !== undefined) task.due = due;

      tasks.push(task);
      current = { task, indent, notes: [] };
      continue;
    }

    if (current) {
      if (line.text.trim() === "") continue;
      const indent = indentWidth(/^[ \t]*/.exec(line.text)?.[0] ?? "");
      if (indent > current.indent) current.notes.push(line.text.trim());
      else closeCurrent();
    }
  }
  closeCurrent();

  if (tasks.length === 0) throw new ListParseError();
  return { tasks, warnings };
}

/** Splits into numbered lines, dropping fenced code blocks. */
function contentLines(markdown: string): Line[] {
  const lines: Line[] = [];
  let fence: string | undefined;
  markdown
    .replace(/^\uFEFF/, "")
    .split(/\r\n|\r|\n/)
    .forEach((text, index) => {
      const marker = FENCE.exec(text)?.[1];
      if (fence) {
        if (marker === fence) fence = undefined;
        return;
      }
      if (marker) {
        fence = marker;
        return;
      }
      lines.push({ number: index + 1, text });
    });
  return lines;
}

function parseHeading(line: Line, cycleStart: string, warnings: ParseWarning[]): Heading | null {
  const match = HEADING.exec(line.text);
  if (!match) return null;
  const level = match[1]!.length;
  let name = (match[2] ?? "").trim();
  const inherited: Inherited = {};

  // Trailing markers can come in any order: "Name — urgente (até 15/12) (2/10)".
  for (let changed = true; changed;) {
    changed = false;
    const count = HEADING_COUNT.exec(name);
    if (count) {
      name = name.slice(0, count.index).trimEnd();
      changed = true;
    }
    const due = DAY_MONTH_DUE.exec(name);
    if (due && name.slice(due.index + due[0].length).trim() === "") {
      const date = dayMonthDate(due[1]!, cycleStart);
      if (date) inherited.due ??= date;
      else warnings.push({ code: "invalid_due_date", line: line.number, text: due[0] });
      name = name.slice(0, due.index).trimEnd();
      changed = true;
    }
    const priority = HEADING_PRIORITY.exec(name);
    const value = priority ? PRIORITY_WORDS[foldWord(priority[1]!)] : undefined;
    if (priority && value !== undefined) {
      if (value !== null) inherited.priority ??= value;
      name = name.slice(0, priority.index).trimEnd();
      changed = true;
    }
  }
  name = name.replace(HEADING_NUMBER, "").trim() || (match[2] ?? "").trim();

  return { level, name, line: line.number, ...inherited };
}

/**
 * The title is a lone heading at the shallowest level on the first non-blank
 * line. The next level present is the project; the one after it is the group.
 */
function headingLevels(
  headings: Heading[],
  firstLine: number | undefined,
): {
  projectLevel?: number;
  groupLevel?: number;
  titleLine?: number;
} {
  const levels = [...new Set(headings.map((h) => h.level))].sort((a, b) => a - b);
  const top = levels[0];
  const first = headings[0];
  const atTop = headings.filter((h) => h.level === top);
  const isTitle =
    first !== undefined && first.line === firstLine && first.level === top && atTop.length === 1;
  const rest = isTitle ? levels.slice(1) : levels;
  return {
    projectLevel: rest[0],
    groupLevel: rest[1],
    titleLine: isTitle ? first.line : undefined,
  };
}

function readTaskMarkers(
  raw: string,
  lineNumber: number,
  cycleStart: string,
  warnings: ParseWarning[],
): { text: string; priority?: Priority; due?: string } {
  let text = raw;
  const result: { priority?: Priority; due?: string } = {};

  const priority = PRIORITY_MARKER.exec(text);
  if (priority) {
    result.priority = Number(priority[2]) as Priority;
    text = text.replace(PRIORITY_MARKER, "$1");
  }

  const iso = ISO_DUE.exec(text);
  if (iso) {
    if (isValidDate(iso[2]!)) {
      result.due = iso[2]!;
      text = text.replace(ISO_DUE, "$1");
    } else {
      warnings.push({ code: "invalid_due_date", line: lineNumber, text: iso[0].trim() });
    }
  }

  const dayMonth = DAY_MONTH_DUE.exec(text);
  if (dayMonth) {
    const date = dayMonthDate(dayMonth[1]!, cycleStart);
    if (date) {
      result.due ??= date;
      text = text.replace(DAY_MONTH_DUE, " ");
    } else {
      warnings.push({ code: "invalid_due_date", line: lineNumber, text: dayMonth[0] });
    }
  }

  return { text: normalize(text), ...result };
}

/**
 * `DD/MM/YYYY`, or `DD/MM` in the year that puts it closest to cycleStart: a
 * date a few days before the cycle is overdue, not due next year.
 */
function dayMonthDate(value: string, cycleStart: string): string | undefined {
  const match = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(value.trim());
  if (!match) return undefined;
  const day = Number(match[1]);
  const month = Number(match[2]);
  if (match[3]) {
    const date = isoDate(Number(match[3]), month, day);
    return isValidDate(date) ? date : undefined;
  }
  const startYear = Number(cycleStart.slice(0, 4));
  const start = Date.parse(cycleStart);
  let best: { date: string; distance: number } | undefined;
  // Eight years either way always reach a 29/02.
  for (let year = startYear - 8; year <= startYear + 8; year++) {
    const date = isoDate(year, month, day);
    if (!isValidDate(date)) continue;
    const distance = Math.abs(Date.parse(date) - start);
    // Ties go to the later date: years run in ascending order.
    if (!best || distance <= best.distance) best = { date, distance };
  }
  return best?.date;
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function taskHash(project: string, group: string | undefined, text: string): string {
  return createHash("sha256")
    .update(`${project}\n${group ?? ""}\n${text}`)
    .digest("hex")
    .slice(0, 8);
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function foldWord(word: string): string {
  return word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function indentWidth(whitespace: string): number {
  return [...whitespace].reduce((width, char) => width + (char === "\t" ? 4 : 1), 0);
}
