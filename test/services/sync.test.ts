import { describe, expect, it } from "vitest";
import {
  contentHash,
  findCompletion,
  isDrift,
  isFresh,
  rollCycles,
  syncSnapshot,
  type SyncResult,
} from "../../src/services/index.js";
import { ListParseError } from "../../src/sources/index.js";
import { emptyState, type State, stateSchema } from "../../src/store/index.js";

const T1 = "2026-12-09T09:00:00.000Z";
const T2 = "2026-12-09T15:00:00.000Z";
const rolled = (state: State = emptyState()) =>
  rollCycles(state, { lengthDays: 7, startedAt: "2026-12-07" }, "2026-12-09").state;

const doc = (lines: string[]) => `## work\n${lines.join("\n")}\n`;
const sync = (state: State, content: string, now = T1, confirm = false) =>
  syncSnapshot({ state, sourceId: "pending", content, via: "agent", now, confirm });
const saved = (result: SyncResult) => {
  if (result.status !== "saved") throw new Error("expected saved");
  return result;
};
const texts = (tasks: { text: string }[]) => tasks.map((t) => t.text);

describe("syncSnapshot", () => {
  it("stores the snapshot metadata and counts done tasks of a first sync as completed now", () => {
    const content = doc(["- [ ] a", "- [x] b"]);
    const result = saved(sync(rolled(), content));
    const snapshot = result.state.snapshots.pending!;
    expect(snapshot).toEqual({
      syncedAt: T1,
      via: "agent",
      contentHash: contentHash(content),
      taskCount: 2,
      doneIds: [result.parsed.tasks[1]!.id],
      fullSyncedAt: T1,
      patches: 0,
    });
    expect(texts(result.completed)).toEqual(["b"]);
    expect(findCompletion(result.state, result.parsed.tasks[1]!.id)?.at).toBe(T1);
    expect(() => stateSchema.parse(result.state)).not.toThrow();
  });

  it("records tasks done between snapshots at the sync time", () => {
    const first = saved(sync(rolled(), doc(["- [ ] a", "- [ ] b", "- [x] c"])));
    const second = saved(sync(first.state, doc(["- [x] a", "- [ ] b", "- [x] c"]), T2));
    expect(texts(second.completed)).toEqual(["a"]);
    const [a, , c] = second.parsed.tasks;
    expect(findCompletion(second.state, a!.id)?.at).toBe(T2);
    expect(findCompletion(second.state, c!.id)?.at).toBe(T1);
  });

  it("reports and un-records tasks reopened in the source", () => {
    const first = saved(sync(rolled(), doc(["- [x] a", "- [ ] b"])));
    const second = saved(sync(first.state, doc(["- [ ] a", "- [ ] b"]), T2));
    expect(texts(second.reopened)).toEqual(["a"]);
    expect(findCompletion(second.state, second.parsed.tasks[0]!.id)).toBeUndefined();
  });

  it("counts a task finished in an earlier cycle and done again in this one", () => {
    const content = doc(["- [x] a"]);
    const lastWeek = rollCycles(
      emptyState(),
      { lengthDays: 7, startedAt: "2026-11-30" },
      "2026-12-01",
    ).state;
    const first = saved(
      syncSnapshot({
        state: lastWeek,
        sourceId: "pending",
        content,
        via: "agent",
        now: "2026-12-01T10:00:00.000Z",
      }),
    );
    const reopened = saved(sync(rolled(first.state), doc(["- [ ] a"])));
    const again = saved(sync(reopened.state, content, T2));
    expect(texts(again.completed)).toEqual(["a"]);
    expect(findCompletion(again.state, again.parsed.tasks[0]!.id)).toEqual({
      at: T2,
      inCurrentCycle: true,
    });
  });

  it("does not re-record a task still done from an earlier cycle", () => {
    const content = doc(["- [x] a", "- [ ] b"]);
    const lastWeek = rollCycles(
      emptyState(),
      { lengthDays: 7, startedAt: "2026-11-30" },
      "2026-12-01",
    ).state;
    const first = saved(
      syncSnapshot({
        state: lastWeek,
        sourceId: "pending",
        content,
        via: "agent",
        now: "2026-12-01T10:00:00.000Z",
      }),
    );
    const next = saved(sync(rolled(first.state), content, T2));
    expect(next.completed).toEqual([]);
    expect(next.unchanged).toBe(true);
  });

  it("refuses a change of more than 30% unless confirmed", () => {
    const tenTasks = doc(Array.from({ length: 10 }, (_, i) => `- [ ] t${i}`));
    const first = saved(sync(rolled(), tenTasks));

    const sixTasks = doc(Array.from({ length: 6 }, (_, i) => `- [ ] t${i}`));
    const refused = sync(first.state, sixTasks, T2);
    expect(refused).toMatchObject({ status: "drift", previousCount: 10, newCount: 6 });

    const accepted = saved(sync(first.state, sixTasks, T2, true));
    expect(accepted.state.snapshots.pending!.taskCount).toBe(6);

    const sevenTasks = doc(Array.from({ length: 7 }, (_, i) => `- [ ] t${i}`));
    expect(sync(first.state, sevenTasks, T2).status).toBe("saved");
  });

  it("rejects content with no list and leaves the state alone", () => {
    expect(() => sync(rolled(), "Just a paragraph.")).toThrow(ListParseError);
  });

  it("needs a current cycle", () => {
    expect(() => sync(emptyState(), doc(["- a"]))).toThrow(/rollCycles/);
  });
});

describe("isDrift", () => {
  it.each([
    [10, 13, false],
    [10, 14, true],
    [10, 7, false],
    [10, 6, true],
    [0, 50, false],
  ])("%i → %i is drift: %s", (previous, next, drift) => {
    expect(isDrift(previous, next)).toBe(drift);
  });
});

describe("isFresh", () => {
  const snapshot = {
    syncedAt: T1,
    via: "agent" as const,
    contentHash: contentHash(""),
    taskCount: 1,
    doneIds: [],
  };
  it("is fresh for 10 minutes", () => {
    expect(isFresh(snapshot, new Date("2026-12-09T09:09:59.999Z"))).toBe(true);
    expect(isFresh(snapshot, new Date("2026-12-09T09:10:00.000Z"))).toBe(false);
    expect(isFresh(snapshot, new Date("2026-12-09T08:59:00.000Z"))).toBe(false);
    expect(isFresh(undefined, new Date(T1))).toBe(false);
  });
});
