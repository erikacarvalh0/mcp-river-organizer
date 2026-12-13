import { type Lang, t } from "../i18n/index.js";
import { partOfDay, renderPriorities, renderRecap, taskLabel } from "../render/index.js";
import {
  addDays,
  type Clock,
  completedOn,
  isDone,
  todaysPriorities,
  today,
} from "../services/index.js";
import type { Task } from "../sources/index.js";
import type { State } from "../store/index.js";

export type Scope = "today" | "week";

export const TOMORROW_COUNT = 3;
export const WEEK_COUNT = 10;

/** From 18:00 the check-in looks back at the day and ahead to tomorrow (SPEC §7). */
export function isEvening(clock: Clock): boolean {
  return partOfDay(clock) === "evening";
}

/** "Today you planned to start with: …", when an evening check-in picked today's first task. */
export function plannedLine(
  tasks: Task[],
  state: State,
  clock: Clock,
  lang: Lang,
): string | undefined {
  const plan = state.plannedTask;
  if (!plan || plan.date !== today(clock) || isEvening(clock)) return undefined;
  const task = tasks.find((candidate) => candidate.id === plan.taskId);
  if (!task || isDone(task, state)) return undefined;
  return ` ${t("render.planned", lang, { task: taskLabel(task) })}`;
}

/**
 * What follows the progress bars: today's (or the week's) priorities, or in the
 * evening the recap of the day and tomorrow's top 3.
 */
export function agendaSections(
  tasks: Task[],
  state: State,
  clock: Clock,
  lang: Lang,
  scope: Scope = "today",
): string[] {
  const day = today(clock);
  if (isEvening(clock)) {
    const tomorrow = addDays(day, 1);
    return [
      renderRecap(completedOn(tasks, state, day, clock.timeZone), lang),
      renderPriorities(
        todaysPriorities(tasks, state, tomorrow, TOMORROW_COUNT),
        lang,
        t("render.tomorrow", lang),
      ),
    ];
  }
  if (scope === "week") {
    return [
      renderPriorities(
        todaysPriorities(tasks, state, day, WEEK_COUNT),
        lang,
        t("checkin.week_priorities", lang),
      ),
    ];
  }
  return [renderPriorities(todaysPriorities(tasks, state, day), lang)];
}
