import type { Config, CycleRecord, State } from "../store/index.js";
import { addDays, daysBetween } from "./clock.js";

export type CycleSettings = Config["cycle"];

export interface RollResult {
  state: State;
  /** The cycle that contains today. */
  current: CycleRecord;
  /** Cycles closed by this roll, oldest first. Empty when nothing changed. */
  closed: CycleRecord[];
}

/**
 * Makes sure the last cycle in the state contains `today` (SPEC §5).
 *
 * With no history, the first cycle starts at `settings.startedAt`. After that,
 * an ended cycle is followed by new ones back to back, each `lengthDays` long,
 * until one contains today: no cycle is skipped, even an empty one. If the
 * clock went backwards, nothing changes. Never mutates `state`.
 */
export function rollCycles(state: State, settings: CycleSettings, today: string): RollResult {
  const cycles = [...state.cycles];
  const closed: CycleRecord[] = [];

  if (cycles.length === 0) {
    cycles.push(newCycle(settings.startedAt, settings.lengthDays));
  }
  for (let last = cycles.at(-1)!; last.endsAt <= today; last = cycles.at(-1)!) {
    closed.push(last);
    cycles.push(newCycle(last.endsAt, settings.lengthDays));
  }

  const current = cycles.at(-1)!;
  const changed = cycles.length !== state.cycles.length;
  return { state: changed ? { ...state, cycles } : state, current, closed };
}

/**
 * Ends the current cycle and starts a new one today, `lengthDays` long. The
 * ended cycle keeps its completions and now ends today (exclusive). If the
 * current cycle started today, it is reshaped in place instead.
 */
export function restartCycle(state: State, lengthDays: number, today: string): State {
  const cycles = [...state.cycles];
  const last = cycles.at(-1);
  if (last && last.startedAt >= today) {
    cycles[cycles.length - 1] = { ...last, startedAt: today, endsAt: addDays(today, lengthDays) };
  } else {
    if (last) cycles[cycles.length - 1] = { ...last, endsAt: today };
    cycles.push(newCycle(today, lengthDays));
  }
  return { ...state, cycles };
}

/** "Day 3 of 7": 1-based day of `today` in the cycle, kept within the cycle. */
export function cycleDay(cycle: CycleRecord, today: string): { day: number; length: number } {
  const length = daysBetween(cycle.startedAt, cycle.endsAt);
  const day = Math.min(Math.max(daysBetween(cycle.startedAt, today) + 1, 1), length);
  return { day, length };
}

/** Records that a task was completed at `at` (ISO timestamp), in the current cycle. */
export function recordCompletion(
  state: State,
  taskId: string,
  at: string,
  preexisting = false,
): State {
  return updateCurrent(state, (cycle) => {
    const next = { ...cycle, completions: { ...cycle.completions, [taskId]: at } };
    if (preexisting && !cycle.preexisting?.includes(taskId)) {
      next.preexisting = [...(cycle.preexisting ?? []), taskId];
    }
    return next;
  });
}

/** Undoes a completion in the current cycle. Earlier cycles are history and stay as they are. */
export function removeCompletion(state: State, taskId: string): State {
  const current = state.cycles.at(-1);
  if (!current || !(taskId in current.completions)) return state;
  return updateCurrent(state, (cycle) => {
    const completions = { ...cycle.completions };
    delete completions[taskId];
    const next = { ...cycle, completions };
    if (cycle.preexisting) next.preexisting = cycle.preexisting.filter((id) => id !== taskId);
    return next;
  });
}

/**
 * The most recent completion of a task, and whether it happened in the current
 * cycle. Progress uses it to leave out tasks finished in earlier cycles.
 */
export function findCompletion(
  state: State,
  taskId: string,
): { at: string; inCurrentCycle: boolean } | undefined {
  for (let i = state.cycles.length - 1; i >= 0; i--) {
    const at = state.cycles[i]!.completions[taskId];
    if (at !== undefined) return { at, inCurrentCycle: i === state.cycles.length - 1 };
  }
  return undefined;
}

function newCycle(startedAt: string, lengthDays: number): CycleRecord {
  return { startedAt, endsAt: addDays(startedAt, lengthDays), completions: {} };
}

function updateCurrent(state: State, update: (cycle: CycleRecord) => CycleRecord): State {
  const current = state.cycles.at(-1);
  if (!current) throw new Error("No current cycle: call rollCycles first.");
  return { ...state, cycles: [...state.cycles.slice(0, -1), update(current)] };
}
