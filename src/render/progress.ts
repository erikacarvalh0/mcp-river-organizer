import type { ProjectProgress } from "../services/index.js";
import { type Lang, t } from "../i18n/index.js";
import { cleanText, displayWidth, padEnd, truncate } from "./text.js";

export const BAR_WIDTH = 20;
export const MAX_NAME_WIDTH = 16;

/** Filled cells: round(percent / 5), but never empty with progress or full with work left. */
export function filledCells(percent: number): number {
  if (percent <= 0) return 0;
  if (percent >= 100) return BAR_WIDTH;
  return Math.min(BAR_WIDTH - 1, Math.max(1, Math.round((percent / 100) * BAR_WIDTH)));
}

export function progressIcon(percent: number): string {
  if (percent >= 100) return "✓";
  return percent > 0 ? "◐" : "○";
}

/** One line per project: icon, padded name, 20-cell bar and right-aligned percent (SPEC §9.2). */
export function renderProgress(projects: ProjectProgress[], lang: Lang): string {
  const visible = projects.filter((p) => p.total > 0);
  if (visible.length === 0) return ` ${t("render.no_progress", lang)}`;
  const names = visible.map((p) => truncate(cleanText(p.project), MAX_NAME_WIDTH));
  const nameWidth = Math.max(...names.map(displayWidth));
  return visible
    .map((p, i) => {
      const filled = filledCells(p.percent);
      const bar = "█".repeat(filled) + "░".repeat(BAR_WIDTH - filled);
      const percent = `${p.percent}%`.padStart(4);
      return ` ${progressIcon(p.percent)} ${padEnd(names[i]!, nameWidth)}   ${bar}  ${percent}`;
    })
    .join("\n");
}
