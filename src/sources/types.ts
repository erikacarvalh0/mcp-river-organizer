/** Task priority: 1 is the highest. */
export type Priority = 1 | 2 | 3;

/** A task as River sees it after parsing a source (SPEC §3.3). */
export interface Task {
  /** `${sourceId}:${hash}`, plus `#2`, `#3`… for identical tasks in the same group. */
  id: string;
  sourceId: string;
  /** Display name of the top-level grouping. */
  project: string;
  /** Optional sub-grouping inside the project. */
  group?: string;
  /** As written in the source, with markers removed. */
  text: string;
  /** Indented lines under the task, shown when it is picked. */
  notes?: string;
  done: boolean;
  priority?: Priority;
  /** YYYY-MM-DD. */
  due?: string;
  /** 1-based line of the task in the parsed content. Write-back uses it for file origins. */
  line: number;
}

export const PARSE_WARNING_CODES = ["invalid_due_date", "empty_task"] as const;
export type ParseWarningCode = (typeof PARSE_WARNING_CODES)[number];

/** Something the parser skipped or could not read. It never stops the parse. */
export interface ParseWarning {
  code: ParseWarningCode;
  /** 1-based line in the parsed content. */
  line: number;
  /** The offending marker or line, for the message. */
  text: string;
}

export interface ParseResult {
  tasks: Task[];
  warnings: ParseWarning[];
}
