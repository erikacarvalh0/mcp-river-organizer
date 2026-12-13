import { readFile, writeFile } from "node:fs/promises";
import { type Task, toggleCheckbox } from "../sources/index.js";
import { type Config, expandHome, type Source, type State, type Store } from "../store/index.js";
import { findCompletion, recordCompletion, removeCompletion } from "./cycle.js";
import { isDone } from "./progress.js";
import { contentHash } from "./sync.js";

/** One change the agent must make in a url source (SPEC §4.3). */
export interface WriteBackChange {
  /** Project, then group when there is one. */
  path: string[];
  text: string;
  done: boolean;
  /** The item's line as River last saw it, to help find it. */
  line: string;
}

export interface WriteBack {
  sourceId: string;
  url: string;
  changes: WriteBackChange[];
}

export type UpdateOutcome = "done" | "undone" | "rolled_back" | "unchanged";

export type UpdateProblemCode =
  "unknown_task" | "file_changed" | "file_encoding" | "done_in_source" | "snapshot_changed";

export interface UpdateResult {
  state: State;
  /** The input tasks, with checkboxes River toggled in a snapshot updated. */
  tasks: Task[];
  changed: { task: Task; outcome: UpdateOutcome }[];
  problems: { taskId: string; task?: Task; code: UpdateProblemCode }[];
  writeBack: WriteBack[];
}

export interface UpdateInput {
  store: Store;
  config: Config;
  /** Rolled state, as returned by collectTasks. */
  state: State;
  /** Current tasks, as returned by collectTasks. */
  tasks: Task[];
  taskIds: string[];
  done: boolean;
  /** The agent could not apply a previous writeBack: undo it in River. */
  writeBackFailed?: boolean;
  /** ISO timestamp recorded for completions. */
  now: string;
}

/**
 * Marks tasks done or open (SPEC §4.3).
 *
 * - url sources with `writeBack: "agent"`: River checks the box in its own
 *   snapshot (so the change shows at once) and returns a `writeBack` block for
 *   the agent. With `writeBackFailed`, it undoes that instead.
 * - url sources with `writeBack: "local"`, inline sources, and items without a
 *   checkbox: River keeps a mark in `localDone`.
 * - file sources: River checks the box in the file itself, changing only that
 *   line, and refuses if the line no longer holds the task (the file changed).
 *
 * Writes changed files and snapshot files; the caller saves the returned state.
 */
export async function updateTasks(input: UpdateInput): Promise<UpdateResult> {
  const { store, config, tasks, done, now } = input;
  const rollback = input.writeBackFailed === true;
  const cycleStart = input.state.cycles.at(-1)?.startedAt;
  if (!cycleStart) throw new Error("No current cycle: call rollCycles first.");

  let state = input.state;
  const result: Omit<UpdateResult, "state" | "tasks"> = {
    changed: [],
    problems: [],
    writeBack: [],
  };
  const toggledIds = new Map<string, boolean>();
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const sources = new Map(config.sources.map((source) => [source.id, source]));
  const snapshots = new Map<string, string>();
  /** File contents after toggles, by expanded path. */
  const files = new Map<string, string>();

  for (const taskId of new Set(input.taskIds)) {
    const task = byId.get(taskId);
    const source = task && sources.get(task.sourceId);
    if (!task || !source) {
      result.problems.push({ taskId, code: "unknown_task" });
      continue;
    }
    const target = rollback ? !done : done;
    if (source.origin.kind === "file") {
      const handled = await viaFile(task, expandHome(source.origin.path), target);
      if (handled) continue;
    }
    if (source.origin.kind === "url" && source.writeBack === "agent") {
      const handled = await viaSnapshot(task, source, target);
      if (handled) continue;
    }
    markLocally(task, target);
  }

  // Files are written once each, after all toggles. In place, so the user's
  // file keeps its permissions, owner and links.
  for (const [path, content] of files) await writeFile(path, content, "utf8");
  for (const [sourceId, content] of snapshots) await store.saveSnapshot(sourceId, content);
  const updated = tasks.map((task) =>
    toggledIds.has(task.id) ? { ...task, done: toggledIds.get(task.id)! } : task,
  );
  return { state, tasks: updated, ...result };

  /** Toggles the box in the user's file. Returns false for an item without a checkbox. */
  async function viaFile(task: Task, path: string, target: boolean): Promise<boolean> {
    if (task.done === target) {
      result.changed.push({ task, outcome: "unchanged" });
      return true;
    }
    let content = files.get(path);
    if (content === undefined) {
      let bytes: Buffer;
      try {
        bytes = await readFile(path);
      } catch {
        result.problems.push({ taskId: task.id, task, code: "file_changed" });
        return true;
      }
      content = bytes.toString("utf8");
      // Only touch files that survive a UTF-8 round trip byte for byte.
      if (!Buffer.from(content, "utf8").equals(bytes)) {
        result.problems.push({ taskId: task.id, task, code: "file_encoding" });
        return true;
      }
    }
    const toggled = toggleCheckbox(content, task, target, task.sourceId, cycleStart!);
    if ("error" in toggled) {
      if (toggled.error === "not_checkbox") return false;
      result.problems.push({ taskId: task.id, task, code: "file_changed" });
      return true;
    }
    files.set(path, toggled.content);
    toggledIds.set(task.id, target);
    setCompletion(task.id, target);
    result.changed.push({ task, outcome: rollback ? "rolled_back" : target ? "done" : "undone" });
    return true;
  }

  /** Toggles the box in the snapshot. Returns false for an item without a checkbox. */
  async function viaSnapshot(task: Task, source: Source, target: boolean): Promise<boolean> {
    if (task.done === target) {
      result.changed.push({ task, outcome: "unchanged" });
      return true;
    }
    const content = snapshots.get(source.id) ?? (await store.loadSnapshot(source.id));
    if (content === null) {
      result.problems.push({ taskId: task.id, task, code: "snapshot_changed" });
      return true;
    }
    const toggled = toggleCheckbox(content, task, target, source.id, cycleStart!);
    if ("error" in toggled) {
      if (toggled.error === "not_checkbox") return false;
      result.problems.push({ taskId: task.id, task, code: "snapshot_changed" });
      return true;
    }

    snapshots.set(source.id, toggled.content);
    toggledIds.set(task.id, target);
    const snapshot = state.snapshots[source.id];
    if (snapshot) {
      const doneIds = snapshot.doneIds.filter((id) => id !== task.id);
      if (target) doneIds.push(task.id);
      state = {
        ...state,
        snapshots: {
          ...state.snapshots,
          [source.id]: { ...snapshot, doneIds, contentHash: contentHash(toggled.content) },
        },
      };
    }
    setCompletion(task.id, target);
    result.changed.push({ task, outcome: rollback ? "rolled_back" : target ? "done" : "undone" });
    if (!rollback && source.origin.kind === "url") {
      addWriteBack(source.id, source.origin.url, {
        path: task.group ? [task.project, task.group] : [task.project],
        text: task.text,
        done: target,
        line: lineOf(content, task.line),
      });
    }
    return true;
  }

  function markLocally(task: Task, target: boolean): void {
    if (isDone(task, state) === target) {
      result.changed.push({ task, outcome: "unchanged" });
      return;
    }
    if (!target && task.done) {
      result.problems.push({ taskId: task.id, task, code: "done_in_source" });
      return;
    }
    const localDone = { ...state.localDone };
    if (target) localDone[task.id] = now;
    else delete localDone[task.id];
    state = { ...state, localDone };
    setCompletion(task.id, target);
    result.changed.push({ task, outcome: rollback ? "rolled_back" : target ? "done" : "undone" });
  }

  function setCompletion(taskId: string, target: boolean): void {
    const completion = findCompletion(state, taskId);
    if (target && !completion?.inCurrentCycle) state = recordCompletion(state, taskId, now);
    if (!target && completion?.inCurrentCycle) state = removeCompletion(state, taskId);
  }

  function addWriteBack(sourceId: string, url: string, change: WriteBackChange): void {
    let block = result.writeBack.find((b) => b.sourceId === sourceId);
    if (!block) {
      block = { sourceId, url, changes: [] };
      result.writeBack.push(block);
    }
    block.changes.push(change);
  }
}

function lineOf(content: string, line: number): string {
  return (content.split(/\r\n|\r|\n/)[line - 1] ?? "").trim();
}
