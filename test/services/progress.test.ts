import { describe, expect, it } from "vitest";
import {
  cycleTasks,
  isDone,
  percentOf,
  projectProgress,
  reconcileCompletions,
  rollCycles,
  todaysPriorities,
} from "../../src/services/index.js";
import type { Task } from "../../src/sources/index.js";
import { emptyState, type State } from "../../src/store/index.js";

const NOW = "2026-12-09T12:00:00Z";
const TODAY = "2026-12-09";

let line = 0;
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id: `s:${id}`,
  sourceId: "s",
  project: "work",
  text: id,
  done: false,
  line: ++line,
  ...extra,
});
const ids = (tasks: Task[]) => tasks.map((t) => t.id.slice(2));

/** Previous cycle 2026-11-30..12-07, current 2026-12-07..12-14. */
const baseState = (previous: Record<string, string> = {}): State =>
  rollCycles(
    {
      ...emptyState(),
      cycles: [{ startedAt: "2026-11-30", endsAt: "2026-12-07", completions: previous }],
    },
    { lengthDays: 7, startedAt: "2026-11-30" },
    TODAY,
  ).state;

describe("isDone", () => {
  it("is true for a checked task or a local mark", () => {
    const state = { ...baseState(), localDone: { "s:b": NOW } };
    expect(isDone(task("a", { done: true }), state)).toBe(true);
    expect(isDone(task("b"), state)).toBe(true);
    expect(isDone(task("c"), state)).toBe(false);
  });
});

describe("reconcileCompletions", () => {
  it("records done tasks never seen completed at now", () => {
    const state = reconcileCompletions([task("a", { done: true }), task("b")], baseState(), NOW);
    expect(state.cycles.at(-1)!.completions).toEqual({ "s:a": NOW });
  });

  it("keeps the original time of a known completion", () => {
    const first = reconcileCompletions([task("a", { done: true })], baseState(), NOW);
    const again = reconcileCompletions([task("a", { done: true })], first, "2026-12-10T08:00:00Z");
    expect(again).toBe(first);
  });

  it("does not re-record a task finished in an earlier cycle", () => {
    const start = baseState({ "s:a": "2026-12-01T09:00:00Z" });
    expect(reconcileCompletions([task("a", { done: true })], start, NOW)).toBe(start);
  });

  it("drops the current-cycle completion of a reopened task, but not history", () => {
    const start = baseState({ "s:old": "2026-12-01T09:00:00Z" });
    const done = reconcileCompletions([task("a", { done: true })], start, NOW);
    const reopened = reconcileCompletions([task("a"), task("old")], done, NOW);
    expect(reopened.cycles.at(-1)!.completions).toEqual({});
    expect(reopened.cycles[0]!.completions).toEqual({ "s:old": "2026-12-01T09:00:00Z" });
  });

  it("counts local marks as done", () => {
    const start = { ...baseState(), localDone: { "s:a": NOW } };
    const state = reconcileCompletions([task("a")], start, NOW);
    expect(state.cycles.at(-1)!.completions).toEqual({ "s:a": NOW });
  });
});

describe("cycleTasks", () => {
  it("keeps open tasks and tasks done in this cycle, drops earlier ones", () => {
    const state = reconcileCompletions(
      [task("new", { done: true })],
      baseState({ "s:old": "2026-12-01T09:00:00Z" }),
      NOW,
    );
    const tasks = [task("open"), task("new", { done: true }), task("old", { done: true })];
    expect(ids(cycleTasks(tasks, state))).toEqual(["open", "new"]);
  });
});

describe("projectProgress", () => {
  it("counts done / total per project in order of first appearance", () => {
    const tasks = [
      task("t1", { project: "travel", done: true }),
      task("c1", { project: "career" }),
      task("t2", { project: "travel", done: true }),
      task("c2", { project: "career", done: true }),
      task("c3", { project: "career" }),
      task("s1", { project: "side" }),
    ];
    const state = reconcileCompletions(tasks, baseState(), NOW);
    expect(projectProgress(tasks, state)).toEqual([
      { project: "travel", done: 2, total: 2, percent: 100 },
      { project: "career", done: 1, total: 3, percent: 33 },
      { project: "side", done: 0, total: 1, percent: 0 },
    ]);
  });

  it("hides a project whose tasks were all finished in earlier cycles", () => {
    const tasks = [task("old", { project: "done-before", done: true }), task("a")];
    const state = baseState({ "s:old": "2026-12-01T09:00:00Z" });
    expect(projectProgress(tasks, state).map((p) => p.project)).toEqual(["work"]);
  });
});

describe("percentOf", () => {
  it.each([
    [0, 0, 0],
    [0, 5, 0],
    [1, 3, 33],
    [2, 3, 67],
    [1, 200, 1],
    [199, 200, 99],
    [5, 5, 100],
  ])("%i of %i is %i%%", (done, total, percent) => {
    expect(percentOf(done, total)).toBe(percent);
  });
});

describe("todaysPriorities", () => {
  const state = baseState();
  const pick = (tasks: Task[], count?: number) =>
    todaysPriorities(tasks, state, TODAY, count).map((p) => p.task.text);

  it("sorts by overdue, due today, priority, then source order", () => {
    const tasks = [
      task("plain"),
      task("p3", { priority: 3 }),
      task("p1", { priority: 1 }),
      task("today", { due: TODAY }),
      task("overdue-p2", { due: "2026-12-01", priority: 2 }),
      task("overdue", { due: "2026-12-08" }),
      task("future-p1", { due: "2026-12-20", priority: 1 }),
      task("plain-2"),
    ];
    expect(pick(tasks, 10)).toEqual([
      "overdue-p2",
      "overdue",
      "today",
      "p1",
      "future-p1",
      "p3",
      "plain",
      "plain-2",
    ]);
  });

  it("returns the top 5 by default, open tasks only, with due flags", () => {
    const tasks = [
      task("done", { done: true, priority: 1 }),
      ...["a", "b", "c", "d", "e", "f"].map((id) => task(id)),
    ];
    expect(pick(tasks)).toEqual(["a", "b", "c", "d", "e"]);

    const [first, second] = todaysPriorities(
      [task("late", { due: "2026-12-08" }), task("now", { due: TODAY })],
      state,
      TODAY,
    );
    expect(first).toMatchObject({ overdue: true, dueToday: false });
    expect(second).toMatchObject({ overdue: false, dueToday: true });
  });

  it("shares the slots across projects, round-robin, in rank order", () => {
    const tasks = [
      ...["a1", "a2", "a3", "a4", "a5", "a6"].map((id) => task(id, { project: "a", priority: 1 })),
      task("b1", { project: "b" }),
      task("b2", { project: "b" }),
      task("c1", { project: "c", priority: 2 }),
    ];
    expect(pick(tasks)).toEqual(["a1", "a2", "c1", "b1", "b2"]);
  });

  it("fills the slots from one project when the others run out", () => {
    const tasks = [
      ...["a1", "a2", "a3", "a4"].map((id) => task(id, { project: "a", priority: 1 })),
      task("b1", { project: "b" }),
    ];
    expect(pick(tasks)).toEqual(["a1", "a2", "a3", "a4", "b1"]);
    expect(pick(tasks, 3)).toEqual(["a1", "a2", "b1"]);
  });

  it("keeps every overdue and due-today task first, whatever the project", () => {
    const tasks = [
      ...["a1", "a2", "a3"].map((id) => task(id, { project: "a", due: "2026-12-01" })),
      task("a-today", { project: "a", due: TODAY }),
      task("a-p1", { project: "a", priority: 1 }),
      task("b1", { project: "b" }),
      task("c1", { project: "c" }),
    ];
    expect(pick(tasks)).toEqual(["a1", "a2", "a3", "a-today", "a-p1"]);
    expect(pick(tasks, 7)).toEqual(["a1", "a2", "a3", "a-today", "a-p1", "b1", "c1"]);
    expect(pick(tasks, 2)).toEqual(["a1", "a2"]);
  });

  it("returns nothing for a zero or negative count", () => {
    expect(pick([task("a")], 0)).toEqual([]);
    expect(pick([task("a")], -1)).toEqual([]);
  });
});
