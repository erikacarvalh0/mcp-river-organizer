import type { PriorityItem } from "../services/index.js";
import { type Lang, t } from "../i18n/index.js";
import { cleanText, displayWidth, padEnd, truncate } from "./text.js";

export const MAX_TASK_WIDTH = 48;

/** DD/MM in pt-BR, MM/DD in en: a due date in the user's habit. */
export function shortDate(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "en" ? "en-US" : lang, {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

function tags(item: PriorityItem, lang: Lang): string {
  const parts: string[] = [];
  if (item.overdue) parts.push(`⚠ ${t("render.overdue", lang)}`);
  else if (item.dueToday) parts.push(`⚠ ${t("render.due_today", lang)}`);
  else if (item.task.due)
    parts.push(t("render.due", lang, { date: shortDate(item.task.due, lang) }));
  if (item.task.priority) parts.push(`!${item.task.priority}`);
  return parts.join(" · ");
}

/** Numbered list of today's priorities, tags aligned in one column (SPEC §9.3). */
export function renderPriorities(
  items: PriorityItem[],
  lang: Lang,
  title = t("render.priorities", lang),
): string {
  if (items.length === 0) return ` ${title}\n  ${t("render.no_priorities", lang)}`;
  const numberWidth = String(items.length).length;
  const labels = items.map(({ task }) =>
    truncate(`[${cleanText(task.project)}] ${cleanText(task.text)}`, MAX_TASK_WIDTH),
  );
  const labelWidth = Math.max(...labels.map(displayWidth));
  const lines = items.map((item, i) => {
    const number = `${String(i + 1).padStart(numberWidth)}.`;
    const tag = tags(item, lang);
    return tag
      ? `  ${number} ${padEnd(labels[i]!, labelWidth)}   ${tag}`
      : `  ${number} ${labels[i]}`;
  });
  return [` ${title}`, ...lines].join("\n");
}
