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
  "error.not_set_up": "River isn't set up yet. Run river_setup first.",
  "error.unknown_source": 'There is no source "{id}" in the config.',
  "error.not_syncable": 'Source "{id}" is a file: River reads it directly, so it needs no sync.',
  "error.inline_missing":
    'The pasted list of source "{id}" is missing. Run river_setup again and paste it.',
  "sync.saved": {
    one: "Synced {id}: 1 task (done: {done}).",
    other: "Synced {id}: {count} tasks (done: {done}).",
  },
  "sync.completed": {
    one: "Done since the last sync (1):",
    other: "Done since the last sync ({count}):",
  },
  "sync.reopened": {
    one: "Open again (1):",
    other: "Open again ({count}):",
  },
  "sync.warnings": "Warnings:",
  "sync.drift": {
    one: "Not synced: {id} now has 1 task, against {previous} last time (a change of more than 30%). River kept the previous copy. Check with the user that the content is complete, then call river_sync_source again with confirm: true.",
    other:
      "Not synced: {id} now has {count} tasks, against {previous} last time (a change of more than 30%). River kept the previous copy. Check with the user that the content is complete, then call river_sync_source again with confirm: true.",
  },
  "status.needs_sync":
    "River needs these sources read by the agent first. Sync each one, then call the same tool again:",
  "status.problems": "Sources with problems:",
  "source.file_not_found": "{id}: file not found.",
  "source.file_unreadable": "{id}: River can't read this file.",
  "source.no_list_found": "{id}: no list of tasks found.",
  "source.inline_missing": "{id}: the pasted list is missing. Run river_setup again.",
  "source.drift_kept_previous": {
    one: "{id}: the new copy has 1 task, against {previous}. Showing the previous copy; sync with confirm: true if the change is right.",
    other:
      "{id}: the new copy has {count} tasks, against {previous}. Showing the previous copy; sync with confirm: true if the change is right.",
  },
  "update.done": { one: "Marked as done (1):", other: "Marked as done ({count}):" },
  "update.undone": { one: "Open again (1):", other: "Open again ({count}):" },
  "update.rolled_back": {
    one: "Undone because the source wasn't updated (1):",
    other: "Undone because the source wasn't updated ({count}):",
  },
  "update.unchanged": { one: "Already that way (1):", other: "Already that way ({count}):" },
  "update.problems": "Not changed:",
  "update.write_back":
    "Apply these changes to the sources now, with your own tools: check or uncheck each item exactly as listed. If a change fails, call river_update_tasks again with the same taskIds and done, plus writeBackFailed: true.",
  "task.unknown_task":
    "{id}: there is no task with this id. Call river_status for the current list.",
  "task.file_pending": "marking tasks in files comes in a later version",
  "task.done_in_source": "it is checked in the source, so River can't reopen it",
  "task.snapshot_changed": "River's copy of the source changed. Sync it again, then retry",
  "context.title": "Let's work on:",
  "context.group": "Group",
  "context.due": "Due",
  "context.priority": "Priority",
  "context.source": "Source",
  "context.notes": "Notes",
  "checkin.week_priorities": "Priorities for the week",
  "checkin.elicit_done": "Anything done? Select the tasks you finished.",
  "checkin.field_done": "Done",
  "checkin.elicit_pick": "Want to work on something now?",
  "checkin.field_pick": "Task",
  "checkin.not_now": "Not now",
  "checkin.nothing_open": "Nothing open in this cycle. Enjoy the day!",
  "checkin.open_tasks": "Open tasks",
  "checkin.fallback":
    "Ask the user which numbers they finished and call river_update_tasks with those ids and done: true. Then ask which task they want to work on and call river_pick_task with its id. Numbers and ids:",
  "cycle.next": {
    one: "Cycles now last 1 day, starting with the next one. The current one (day {day} of {length}) runs until {ends}.",
    other:
      "Cycles now last {count} days, starting with the next one. The current one (day {day} of {length}) runs until {ends}.",
  },
  "cycle.restarted": {
    one: "A new 1-day cycle started today and runs until {ends}.",
    other: "A new {count}-day cycle started today and runs until {ends}.",
  },
  "prompt.river": "Run my River check-in.",
} satisfies Record<string, Message>;

export type MessageKey = keyof typeof en;
