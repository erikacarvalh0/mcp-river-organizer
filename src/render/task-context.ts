import { type Lang, t } from "../i18n/index.js";
import type { Task } from "../sources/index.js";
import type { Source } from "../store/index.js";
import { shortDate } from "./priorities.js";
import { cleanText } from "./text.js";

/** "[project] task", cleaned: how a task is named in lists and forms. */
export function taskLabel(task: Task): string {
  return `[${cleanText(task.project)}] ${cleanText(task.text)}`;
}

/** Everything River knows about a task, for the agent to start working on it. */
export function renderTaskContext(task: Task, source: Source | undefined, lang: Lang): string {
  const lines = [` ${t("context.title", lang)} ${taskLabel(task)}`];
  if (task.group) lines.push(`  ${t("context.group", lang)}: ${cleanText(task.group)}`);
  if (task.due)
    lines.push(`  ${t("context.due", lang)}: ${shortDate(task.due, lang)} (${task.due})`);
  if (task.priority) lines.push(`  ${t("context.priority", lang)}: !${task.priority}`);
  if (source) lines.push(`  ${t("context.source", lang)}: ${sourceLocation(source)}`);
  if (task.notes) {
    lines.push(`  ${t("context.notes", lang)}:`);
    lines.push(...task.notes.split("\n").map((note) => `    ${cleanText(note)}`));
  }
  return lines.join("\n");
}

function sourceLocation(source: Source): string {
  switch (source.origin.kind) {
    case "file":
      return `${source.id} (${source.origin.path})`;
    case "url":
      return `${source.id} (${source.origin.url})`;
    case "inline":
      return source.id;
  }
}
