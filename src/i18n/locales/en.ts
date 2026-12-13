import type { Message } from "../types.js";

/** English messages. This file defines the set of keys; every other locale must match it. */
export const en = {
  "error.invalid_json":
    "{file} is not valid JSON ({detail}). Fix or delete the file, then try again.",
  "error.unsupported_version":
    "{file} was written by a newer river-organizer (format v{found}; this version reads up to v{supported}). Update river-organizer.",
  "error.invalid_schema": {
    one: "{file} has 1 problem:",
    other: "{file} has {count} problems:",
  },
  "error.file_untouched": "River did not change this file.",
  "issue.invalid_source_id": "use lowercase letters, digits and dashes",
  "issue.duplicate_source_id": 'the source id "{id}" is already in use',
  "issue.write_back_required": 'link sources need writeBack: "agent" or "local"',
  "issue.write_back_url_only": "writeBack only applies to link sources",
  "path.root": "(whole file)",
  "error.no_list_found":
    "River found no list in this source. It needs at least one list of tasks (- item or - [ ] item).",
  "warning.invalid_due_date":
    'line {line}: "{text}" is not a valid date, so it was kept in the text',
  "warning.empty_task": "line {line}: a list item with no text was skipped",
  "render.greeting.morning": "Good morning!",
  "render.greeting.afternoon": "Good afternoon!",
  "render.greeting.evening": "Good evening!",
  "render.cycle": "Here's your cycle (day {day} of {length}):",
  "render.no_progress": "No tasks in this cycle yet.",
  "render.priorities": "Today's priorities",
  "render.no_priorities": "Nothing open. Enjoy the day!",
  "render.overdue": "overdue",
  "render.due_today": "due today",
  "render.due": "due {date}",
} satisfies Record<string, Message>;

export type MessageKey = keyof typeof en;
