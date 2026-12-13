import { type Lang, t } from "../i18n/index.js";
import type { Task } from "../sources/index.js";
import { MAX_NAME_WIDTH } from "./progress.js";
import { cleanText, displayWidth, padEnd, truncate } from "./text.js";

/** "Today you finished 3 tasks:" with the tasks grouped by project (SPEC §7). */
export function renderRecap(done: Task[], lang: Lang): string {
  if (done.length === 0) return ` ${t("render.recap_none", lang)}`;
  const projects = [...new Set(done.map((task) => task.project))];
  const names = new Map(projects.map((p) => [p, truncate(cleanText(p), MAX_NAME_WIDTH)]));
  const width = Math.max(...[...names.values()].map(displayWidth));

  const lines = [` ${t("render.recap", lang, { count: done.length })}`];
  for (const project of projects) {
    done
      .filter((task) => task.project === project)
      .forEach((task, i) => {
        const name = i === 0 ? names.get(project)! : "";
        lines.push(`  ${padEnd(name, width)}   ✓ ${cleanText(task.text)}`);
      });
  }
  return lines.join("\n");
}
