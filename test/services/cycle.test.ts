import { describe, expect, it } from "vitest";
import {
  cycleDay,
  findCompletion,
  recordCompletion,
  removeCompletion,
  restartCycle,
  rollCycles,
} from "../../src/services/index.js";
import { type CycleRecord, emptyState, type State, stateSchema } from "../../src/store/index.js";

const weekly = { lengthDays: 7, startedAt: "2026-12-07" };
const cycle = (startedAt: string, endsAt: string, completions = {}): CycleRecord => ({
  startedAt,
  endsAt,
  completions,
});
const withCycles = (...cycles: CycleRecord[]): State => ({ ...emptyState(), cycles });
const spans = (state: State) => state.cycles.map((c) => `${c.startedAt}..${c.endsAt}`);

describe("rollCycles", () => {
  it("opens the first cycle at the configured start", () => {
    const { state, current, closed } = rollCycles(emptyState(), weekly, "2026-12-09");
    expect(spans(state)).toEqual(["2026-12-07..2026-12-14"]);
    expect(current).toBe(state.cycles[0]);
    expect(closed).toEqual([]);
  });

  it("keeps the cycle on its last day and rolls on the day it ends", () => {
    const start = withCycles(cycle("2026-12-07", "2026-12-14"));
    const lastDay = rollCycles(start, weekly, "2026-12-13");
    expect(lastDay.state).toBe(start);
    expect(lastDay.closed).toEqual([]);

    const nextDay = rollCycles(start, weekly, "2026-12-14");
    expect(spans(nextDay.state)).toEqual(["2026-12-07..2026-12-14", "2026-12-14..2026-12-21"]);
    expect(nextDay.closed).toEqual([start.cycles[0]]);
  });

  it("opens every elapsed cycle back to back, empty ones included", () => {
    const { state, current, closed } = rollCycles(
      withCycles(cycle("2026-12-07", "2026-12-14")),
      weekly,
      "2027-01-05",
    );
    expect(spans(state)).toEqual([
      "2026-12-07..2026-12-14",
      "2026-12-14..2026-12-21",
      "2026-12-21..2026-12-28",
      "2026-12-28..2027-01-04",
      "2027-01-04..2027-01-11",
    ]);
    expect(current.startedAt).toBe("2027-01-04");
    expect(closed.map((c) => c.startedAt)).toEqual([
      "2026-12-07",
      "2026-12-14",
      "2026-12-21",
      "2026-12-28",
    ]);
  });

  it.each([
    [1, "2026-12-07", "2026-12-08"],
    [15, "2026-12-07", "2026-12-22"],
    [30, "2026-12-07", "2027-01-06"],
    [365, "2026-12-07", "2027-12-07"],
  ])("supports a %i-day cycle", (lengthDays, startedAt, endsAt) => {
    const { current } = rollCycles(emptyState(), { lengthDays, startedAt }, startedAt);
    expect(current).toMatchObject({ startedAt, endsAt });
  });

  it("uses the new length for cycles opened after a length change", () => {
    const { state } = rollCycles(
      withCycles(cycle("2026-12-07", "2026-12-14")),
      { lengthDays: 15, startedAt: "2026-12-07" },
      "2026-12-30",
    );
    expect(spans(state)).toEqual([
      "2026-12-07..2026-12-14",
      "2026-12-14..2026-12-29",
      "2026-12-29..2027-01-13",
    ]);
  });

  it("does nothing when the clock goes backwards", () => {
    const start = withCycles(cycle("2026-12-07", "2026-12-14"));
    const result = rollCycles(start, weekly, "2026-12-01");
    expect(result.state).toBe(start);
    expect(result.current).toBe(start.cycles[0]);
  });

  it("keeps completions of closed cycles and never mutates the input", () => {
    const start = withCycles(cycle("2026-12-07", "2026-12-14", { "a:1": "2026-12-08T10:00:00Z" }));
    const snapshot = structuredClone(start);
    const { state } = rollCycles(start, weekly, "2026-12-20");
    expect(start).toEqual(snapshot);
    expect(state.cycles[0]!.completions).toEqual({ "a:1": "2026-12-08T10:00:00Z" });
    expect(state.cycles[1]!.completions).toEqual({});
  });

  it("produces a state that passes the schema", () => {
    const { state } = rollCycles(emptyState(), weekly, "2027-03-01");
    expect(() => stateSchema.parse(state)).not.toThrow();
  });
});

describe("restartCycle", () => {
  it("ends the current cycle today and starts a new one", () => {
    const state = restartCycle(
      withCycles(cycle("2026-12-07", "2026-12-14", { "a:1": "2026-12-08T10:00:00Z" })),
      30,
      "2026-12-10",
    );
    expect(spans(state)).toEqual(["2026-12-07..2026-12-10", "2026-12-10..2027-01-09"]);
    expect(state.cycles[0]!.completions).toEqual({ "a:1": "2026-12-08T10:00:00Z" });
  });

  it("reshapes a cycle that started today instead of leaving an empty one", () => {
    const state = restartCycle(
      withCycles(cycle("2026-12-07", "2026-12-14"), cycle("2026-12-14", "2026-12-21")),
      15,
      "2026-12-14",
    );
    expect(spans(state)).toEqual(["2026-12-07..2026-12-14", "2026-12-14..2026-12-29"]);
  });

  it("starts the first cycle when there is no history", () => {
    expect(spans(restartCycle(emptyState(), 7, "2026-12-12"))).toEqual(["2026-12-12..2026-12-19"]);
  });
});

describe("cycleDay", () => {
  const week = cycle("2026-12-07", "2026-12-14");

  it.each([
    ["2026-12-07", 1],
    ["2026-12-09", 3],
    ["2026-12-13", 7],
  ])("on %s is day %i of 7", (date, day) => {
    expect(cycleDay(week, date)).toEqual({ day, length: 7 });
  });

  it("stays within the cycle for dates outside it", () => {
    expect(cycleDay(week, "2026-12-01").day).toBe(1);
    expect(cycleDay(week, "2026-12-20").day).toBe(7);
  });
});

describe("completions", () => {
  const rolled = rollCycles(
    withCycles(cycle("2026-11-30", "2026-12-07", { "a:old": "2026-12-01T09:00:00Z" })),
    weekly,
    "2026-12-09",
  ).state;

  it("records and finds a completion in the current cycle", () => {
    const state = recordCompletion(rolled, "a:new", "2026-12-09T10:00:00Z");
    expect(state.cycles.at(-1)!.completions).toEqual({ "a:new": "2026-12-09T10:00:00Z" });
    expect(findCompletion(state, "a:new")).toEqual({
      at: "2026-12-09T10:00:00Z",
      inCurrentCycle: true,
    });
  });

  it("finds completions from earlier cycles", () => {
    expect(findCompletion(rolled, "a:old")).toEqual({
      at: "2026-12-01T09:00:00Z",
      inCurrentCycle: false,
    });
    expect(findCompletion(rolled, "a:never")).toBeUndefined();
  });

  it("prefers the latest completion of a task done again", () => {
    const state = recordCompletion(rolled, "a:old", "2026-12-09T10:00:00Z");
    expect(findCompletion(state, "a:old")?.inCurrentCycle).toBe(true);
  });

  it("removes a completion only from the current cycle", () => {
    const done = recordCompletion(rolled, "a:new", "2026-12-09T10:00:00Z");
    expect(findCompletion(removeCompletion(done, "a:new"), "a:new")).toBeUndefined();
    expect(removeCompletion(rolled, "a:old")).toBe(rolled);
  });

  it("needs a current cycle", () => {
    expect(() => recordCompletion(emptyState(), "a:1", "2026-12-09T10:00:00Z")).toThrow(
      /rollCycles/,
    );
  });
});
