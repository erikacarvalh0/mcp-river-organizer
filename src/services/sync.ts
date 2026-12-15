import { createHash } from "node:crypto";
import { type ParseResult, parseList, type Task } from "../sources/index.js";
import type { Snapshot, State } from "../store/index.js";
import { findCompletion, recordCompletion, removeCompletion } from "./cycle.js";
import { isDone } from "./progress.js";

/** A url snapshot is reused for this long before River reads the source again (SPEC §4.1). */
export const SNAPSHOT_MAX_AGE_MS = 10 * 60 * 1000;
/** A new snapshot that changes the task count by more than this needs confirmation. */
export const DRIFT_THRESHOLD = 0.3;

export function contentHash(content: string): string {
  return `sha256:${createHash("sha256").update(content).digest("hex")}`;
}

/** True while a snapshot is recent enough to use instead of reading the source again. */
export function isFresh(snapshot: Snapshot | undefined, now: Date): boolean {
  if (!snapshot) return false;
  const age = now.getTime() - Date.parse(snapshot.syncedAt);
  return age >= 0 && age < SNAPSHOT_MAX_AGE_MS;
}

/** True when going from `previous` to `next` tasks is a change of more than 30%. */
export function isDrift(previous: number, next: number): boolean {
  if (previous <= 0) return false;
  return Math.abs(next - previous) / previous > DRIFT_THRESHOLD;
}

export interface SyncInput {
  state: State;
  sourceId: string;
  content: string;
  via: Snapshot["via"];
  /** ISO timestamp of the sync; completions found now are recorded at this time. */
  now: string;
  /** Accept a snapshot even when the drift guard would refuse it. */
  confirm?: boolean;
  /** The source's own version for this content, if the agent knows it. */
  version?: string;
  /** The content is River's copy with a patch applied, not a full copy (SPEC §4.1). */
  patched?: boolean;
}

export type SyncResult =
  | {
      status: "saved";
      state: State;
      parsed: ParseResult;
      /** Tasks that became done since the previous snapshot. */
      completed: Task[];
      /** Tasks done in the previous snapshot that are open again. */
      reopened: Task[];
      /** Same content as the previous snapshot: only `syncedAt` changed. */
      unchanged: boolean;
    }
  | { status: "drift"; previousCount: number; newCount: number; parsed: ParseResult };

/**
 * Turns fresh content from a url or inline source into its new snapshot
 * (SPEC §4.1, §4.3). Parses it, applies the drift guard, and updates the
 * current cycle's completions from what changed since the previous snapshot.
 * The caller writes `content` to the snapshot file and saves the state.
 *
 * Call it after `rollCycles`: due dates are read from the current cycle's start.
 * @throws ListParseError when the content has no task.
 */
export function syncSnapshot(input: SyncInput): SyncResult {
  const { state, sourceId, content, via, now, confirm = false, version, patched = false } = input;
  const cycleStart = state.cycles.at(-1)?.startedAt;
  if (!cycleStart) throw new Error("No current cycle: call rollCycles first.");

  const parsed = parseList(content, sourceId, cycleStart);
  const previous = state.snapshots[sourceId];
  const newCount = parsed.tasks.length;
  if (previous && !confirm && isDrift(previous.taskCount, newCount)) {
    return { status: "drift", previousCount: previous.taskCount, newCount, parsed };
  }

  const previousDone = new Set(previous?.doneIds ?? []);
  const completed: Task[] = [];
  const reopened: Task[] = [];
  let next = state;
  for (const task of parsed.tasks) {
    const completion = findCompletion(next, task.id);
    if (isDone(task, next)) {
      // Done now and not in the previous snapshot: completed at this sync.
      // A first snapshot counts its done tasks too, unless River already knew them.
      const isNew = previous ? !previousDone.has(task.id) : !completion;
      if (isNew && !completion?.inCurrentCycle) {
        // On a first snapshot River can't tell when they were done.
        next = recordCompletion(next, task.id, now, !previous);
        completed.push(task);
      }
    } else {
      if (previousDone.has(task.id)) reopened.push(task);
      if (completion?.inCurrentCycle) next = removeCompletion(next, task.id);
    }
  }

  const hash = contentHash(content);
  const snapshot: Snapshot = {
    syncedAt: now,
    via,
    contentHash: hash,
    taskCount: newCount,
    doneIds: parsed.tasks.filter((t) => t.done).map((t) => t.id),
  };
  if (version !== undefined) snapshot.version = version;
  if (patched) {
    if (previous?.fullSyncedAt !== undefined) snapshot.fullSyncedAt = previous.fullSyncedAt;
    snapshot.patches = (previous?.patches ?? 0) + 1;
  } else {
    snapshot.fullSyncedAt = now;
    snapshot.patches = 0;
  }
  next = { ...next, snapshots: { ...next.snapshots, [sourceId]: snapshot } };
  return {
    status: "saved",
    state: next,
    parsed,
    completed,
    reopened,
    unchanged: previous?.contentHash === hash,
  };
}

/**
 * Renews a snapshot whose source the agent reports unchanged (SPEC §4.1): same
 * `version` as the stored one. Only `syncedAt` moves, so the content is not
 * sent again. Returns undefined when there is no snapshot with that version.
 */
export function renewSnapshot(
  state: State,
  sourceId: string,
  version: string,
  now: string,
): State | undefined {
  const previous = state.snapshots[sourceId];
  if (previous?.version === undefined || previous.version !== version) return undefined;
  return {
    ...state,
    snapshots: { ...state.snapshots, [sourceId]: { ...previous, syncedAt: now } },
  };
}
