import type { Task } from "../sources/index.js";
import type { State } from "../store/index.js";
import { localDate } from "./clock.js";
import { findCompletion, recordCompletion, removeCompletion } from "./cycle.js";

/** A task is done when its source says so or River keeps a local mark (SPEC §4.3). */
export function isDone(task: Task, state: State): boolean {
  return task.done || task.id in state.localDone;
}

/**
 * Brings the current cycle's completions in line with what the sources say now.
 *
 * - A done task River has never seen completed is recorded as completed at
 *   `now`, so it counts in the current cycle (SPEC §5).
 * - A task that is open again loses its completion in the current cycle.
 *   Completions in earlier cycles are history and stay.
 *
 * Done tasks of a source read for the first time (`firstRead`) are recorded as
 * pre-existing: they count in progress but not in the evening recap.
 *
 * Call it after `rollCycles`. Never mutates `state`.
 */
export function reconcileCompletions(
  tasks: Task[],
  state: State,
  now: string,
  firstRead: ReadonlySet<string> = new Set(),
): State {
  let next = state;
  for (const task of tasks) {
    const completion = findCompletion(next, task.id);
    if (isDone(task, next)) {
      if (!completion) {
        next = recordCompletion(next, task.id, now, firstRead.has(task.sourceId));
      }
    } else if (completion?.inCurrentCycle) {
      next = removeCompletion(next, task.id);
    }
  }
  return next;
}

/**
 * The tasks that belong to the current cycle: every open task, plus done tasks
 * completed during this cycle. Tasks finished in an earlier cycle are left out.
 */
export function cycleTasks(tasks: Task[], state: State): Task[] {
  return tasks.filter((task) => {
    if (!isDone(task, state)) return true;
    const completion = findCompletion(state, task.id);
    return completion === undefined || completion.inCurrentCycle;
  });
}

export interface ProjectProgress {
  project: string;
  done: number;
  total: number;
  /** 0 to 100. Only 0 when nothing is done and only 100 when everything is. */
  percent: number;
}

/**
 * Progress per project for the current cycle's tasks, in order of first
 * appearance. Projects with no task in the cycle don't appear.
 */
export function projectProgress(tasks: Task[], state: State): ProjectProgress[] {
  const byProject = new Map<string, { done: number; total: number }>();
  for (const task of cycleTasks(tasks, state)) {
    const entry = byProject.get(task.project) ?? { done: 0, total: 0 };
    entry.total++;
    if (isDone(task, state)) entry.done++;
    byProject.set(task.project, entry);
  }
  return [...byProject].map(([project, { done, total }]) => ({
    project,
    done,
    total,
    percent: percentOf(done, total),
  }));
}

/** Rounded percent that never shows 0% with progress or 100% with work left. */
export function percentOf(done: number, total: number): number {
  if (total <= 0 || done <= 0) return 0;
  if (done >= total) return 100;
  return Math.min(99, Math.max(1, Math.round((done / total) * 100)));
}

export interface PriorityItem {
  task: Task;
  overdue: boolean;
  dueToday: boolean;
}

export const DEFAULT_PRIORITY_COUNT = 5;

interface RankedItem extends PriorityItem {
  rank: number;
}

/**
 * Today's priorities (SPEC §5). Open tasks are ranked by overdue, due today,
 * priority (!1, !2, !3, then none) and source order. Overdue and due-today
 * tasks come first, whatever their project. The remaining slots go round-robin
 * across projects, so one project with many high-priority tasks can't take
 * the whole list. The result is in rank order. `tasks` must be in source order.
 */
export function todaysPriorities(
  tasks: Task[],
  state: State,
  today: string,
  count = DEFAULT_PRIORITY_COUNT,
): PriorityItem[] {
  const limit = Math.max(0, count);
  const ranked: RankedItem[] = tasks
    .map((task, order) => ({ task, order }))
    .filter(({ task }) => !isDone(task, state))
    .map(({ task, order }) => ({
      task,
      order,
      overdue: task.due !== undefined && task.due < today,
      dueToday: task.due === today,
    }))
    .sort(
      (a, b) =>
        Number(b.overdue) - Number(a.overdue) ||
        Number(b.dueToday) - Number(a.dueToday) ||
        (a.task.priority ?? 4) - (b.task.priority ?? 4) ||
        a.order - b.order,
    )
    .map(({ task, overdue, dueToday }, rank) => ({ task, overdue, dueToday, rank }));

  const urgent = ranked.filter((item) => item.overdue || item.dueToday).slice(0, limit);
  const picked = [...urgent, ...roundRobin(ranked, limit - urgent.length)];
  return picked
    .sort((a, b) => a.rank - b.rank)
    .map(({ task, overdue, dueToday }) => ({ task, overdue, dueToday }));
}

/**
 * Up to `slots` of the items that are neither overdue nor due today: one per
 * project per round, projects in the order of their best-ranked task.
 */
function roundRobin(ranked: RankedItem[], slots: number): RankedItem[] {
  const queues = new Map<string, RankedItem[]>();
  for (const item of ranked) {
    if (item.overdue || item.dueToday) continue;
    const queue = queues.get(item.task.project) ?? [];
    queue.push(item);
    queues.set(item.task.project, queue);
  }
  const picked: RankedItem[] = [];
  for (let round = 0; picked.length < slots; round++) {
    const taken = [...queues.values()].map((queue) => queue[round]).filter((item) => !!item);
    if (taken.length === 0) break;
    picked.push(...taken.slice(0, slots - picked.length));
  }
  return picked;
}

/**
 * Tasks completed on `date` (YYYY-MM-DD in `timeZone`) and still done, in source
 * order: the evening recap (SPEC §7).
 */
export function completedOn(tasks: Task[], state: State, date: string, timeZone: string): Task[] {
  const preexisting = new Set(state.cycles.at(-1)?.preexisting ?? []);
  return tasks.filter((task) => {
    if (!isDone(task, state) || preexisting.has(task.id)) return false;
    const completion = findCompletion(state, task.id);
    return completion !== undefined && localDate(new Date(completion.at), timeZone) === date;
  });
}
