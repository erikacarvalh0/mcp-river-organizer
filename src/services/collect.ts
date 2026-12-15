import { readFile } from "node:fs/promises";
import {
  InlineMissingError,
  ListParseError,
  type NeedsSync,
  parseList,
  readUrl,
  type Task,
  type UrlOriginOptions,
} from "../sources/index.js";
import { type Config, expandHome, type Source, type State, type Store } from "../store/index.js";
import type { Clock } from "./clock.js";
import { today } from "./clock.js";
import { rollCycles } from "./cycle.js";
import { reconcileCompletions } from "./progress.js";
import { acceptsPatch } from "./patch.js";
import { isFresh, syncSnapshot } from "./sync.js";

export type SourceProblemCode =
  "file_not_found" | "file_unreadable" | "no_list_found" | "inline_missing" | "drift_kept_previous";

/** A source that could not be used this time; the others still are (SPEC §7). */
export interface SourceProblem {
  sourceId: string;
  code: SourceProblemCode;
  /** For drift_kept_previous: task counts. */
  count?: number;
  previous?: number;
}

export interface Collected {
  /** All tasks, in config order then source order. */
  tasks: Task[];
  /** The rolled and reconciled state, to be saved. */
  state: State;
  problems: SourceProblem[];
  /** Url sources River could not read itself and has no fresh snapshot of. */
  needsSync: NeedsSync[];
}

export interface CollectOptions {
  store: Store;
  clock: Clock;
  config: Config;
  state: State;
  fetch?: UrlOriginOptions;
}

/**
 * Reads every source (SPEC §7, "load tasks from all sources"): rolls the cycle,
 * reads files and inline lists, uses a url's fresh snapshot or fetches it,
 * then reconciles completions. A failing source becomes a `problem`; a url
 * that needs the agent becomes a `needsSync`. A url River fetched itself has
 * its snapshot file written here; the caller saves the returned state.
 */
export async function collectTasks(options: CollectOptions): Promise<Collected> {
  const { store, clock, config } = options;
  const now = clock.now();
  let state = rollCycles(options.state, config.cycle, today(clock)).state;
  const cycleStart = state.cycles.at(-1)!.startedAt;

  const tasks: Task[] = [];
  const problems: SourceProblem[] = [];
  const needsSync: NeedsSync[] = [];

  for (const source of config.sources) {
    try {
      const result = await readSource(source);
      tasks.push(...result);
    } catch (error) {
      const code = problemCode(error);
      if (!code) throw error;
      problems.push({ sourceId: source.id, code });
    }
  }

  const seen = new Set(state.seenSources ?? []);
  const firstRead = new Set(config.sources.map((s) => s.id).filter((id) => !seen.has(id)));
  for (const problem of problems) firstRead.delete(problem.sourceId);
  state = reconcileCompletions(tasks, state, now.toISOString(), firstRead);
  const read = config.sources
    .map((s) => s.id)
    .filter(
      (id) => seen.has(id) || (firstRead.has(id) && !needsSync.some((n) => n.sourceId === id)),
    );
  state = { ...state, seenSources: read };
  return { tasks, state, problems, needsSync };

  async function readSource(source: Source): Promise<Task[]> {
    const { origin } = source;
    switch (origin.kind) {
      case "file":
        return parseList(await readFile(expandHome(origin.path), "utf8"), source.id, cycleStart)
          .tasks;
      case "inline": {
        const content = await store.loadSnapshot(source.id);
        if (content === null) throw new InlineMissingError(source.id);
        return parseList(content, source.id, cycleStart).tasks;
      }
      case "url":
        return readUrlSource(source.id, origin.url);
    }
  }

  async function readUrlSource(sourceId: string, url: string): Promise<Task[]> {
    const snapshot = state.snapshots[sourceId];
    if (isFresh(snapshot, now)) {
      const content = await store.loadSnapshot(sourceId);
      if (content !== null) return parseList(content, sourceId, cycleStart).tasks;
    }

    const read = await readUrl(sourceId, url, options.fetch);
    if ("needsSync" in read) {
      const lastVersion = snapshot?.version;
      needsSync.push(
        lastVersion
          ? { ...read.needsSync, lastVersion, acceptsPatch: acceptsPatch(snapshot, now) }
          : read.needsSync,
      );
      return [];
    }
    const result = syncSnapshot({
      state,
      sourceId,
      content: read.content,
      via: "fetch",
      now: now.toISOString(),
    });
    if (result.status === "drift") {
      // Show the previous copy and say why; the agent can sync with confirm.
      const previous = await store.loadSnapshot(sourceId);
      problems.push({
        sourceId,
        code: "drift_kept_previous",
        count: result.newCount,
        previous: result.previousCount,
      });
      return previous === null ? [] : parseList(previous, sourceId, cycleStart).tasks;
    }
    await store.saveSnapshot(sourceId, read.content);
    state = result.state;
    return result.parsed.tasks;
  }
}

function problemCode(error: unknown): SourceProblemCode | undefined {
  if (error instanceof ListParseError) return "no_list_found";
  if (error instanceof InlineMissingError) return "inline_missing";
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === "ENOENT") return "file_not_found";
  if (code === "EACCES" || code === "EISDIR" || code === "EPERM") return "file_unreadable";
  return undefined;
}
