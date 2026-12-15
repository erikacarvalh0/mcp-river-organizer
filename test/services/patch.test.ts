import { describe, expect, it } from "vitest";
import {
  acceptsPatch,
  applyEdits,
  PATCH_MAX_AGE_MS,
  PATCH_MAX_CHAIN,
} from "../../src/services/index.js";
import type { Snapshot } from "../../src/store/index.js";

const DOC = "## A\n- [ ] one\n- [ ] two\n  note\n\n## B\n- [ ] one\n";

describe("applyEdits", () => {
  it("applies edits in order, each to the result of the ones before", () => {
    const result = applyEdits(DOC, [
      { old: "- [ ] two", new: "- [x] two" },
      { old: "- [x] two\n  note", new: "- [x] two\n  note, edited" },
      { old: "## B\n- [ ] one\n", new: "## B\n- [ ] one\n- [ ] three\n" },
    ]);
    expect(result).toEqual({
      ok: true,
      content: "## A\n- [ ] one\n- [x] two\n  note, edited\n\n## B\n- [ ] one\n- [ ] three\n",
    });
  });

  it("deletes with an empty replacement", () => {
    expect(applyEdits(DOC, [{ old: "  note\n", new: "" }])).toEqual({
      ok: true,
      content: "## A\n- [ ] one\n- [ ] two\n\n## B\n- [ ] one\n",
    });
  });

  it("refuses an edit whose old text is missing, and names it", () => {
    expect(
      applyEdits(DOC, [
        { old: "- [ ] two", new: "- [x] two" },
        { old: "- [ ] four", new: "- [x] four" },
      ]),
    ).toEqual({ ok: false, code: "edit_not_found", index: 1 });
  });

  it("refuses an edit whose old text occurs more than once", () => {
    expect(applyEdits(DOC, [{ old: "- [ ] one", new: "- [x] one" }])).toEqual({
      ok: false,
      code: "edit_ambiguous",
      index: 0,
      count: 2,
    });
    expect(applyEdits("aaa", [{ old: "aa", new: "b" }])).toMatchObject({
      code: "edit_ambiguous",
      count: 2,
    });
  });

  it("refuses an edit that only matched before an earlier edit changed it", () => {
    expect(
      applyEdits(DOC, [
        { old: "- [ ] two", new: "- [x] two" },
        { old: "- [ ] two", new: "- [ ] 2" },
      ]),
    ).toMatchObject({ ok: false, code: "edit_not_found", index: 1 });
  });

  it("matches across CRLF and LF line endings", () => {
    const crlf = DOC.replace(/\n/g, "\r\n");
    const result = applyEdits(crlf, [{ old: "- [ ] two\r\n  note", new: "- [x] two\n  note" }]);
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.content).toContain("- [x] two\n  note");
  });

  it("refuses an empty old text", () => {
    expect(applyEdits(DOC, [{ old: "", new: "x" }])).toMatchObject({ code: "edit_not_found" });
  });
});

describe("acceptsPatch", () => {
  const NOW = new Date("2026-12-15T12:00:00Z");
  const snapshot = (extra: Partial<Snapshot> = {}): Snapshot => ({
    syncedAt: "2026-12-15T11:00:00.000Z",
    via: "agent",
    contentHash: `sha256:${"0".repeat(64)}`,
    taskCount: 1,
    doneIds: [],
    version: "7",
    fullSyncedAt: "2026-12-15T09:00:00.000Z",
    patches: 3,
    ...extra,
  });
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

  it("takes a patch on a recent full copy with a version", () => {
    expect(acceptsPatch(snapshot(), NOW)).toBe(true);
  });

  it.each([
    ["there is no snapshot", undefined],
    ["the copy has no version", snapshot({ version: undefined })],
    ["the copy predates full-sync tracking", snapshot({ fullSyncedAt: undefined })],
    ["the full copy is a day old", snapshot({ fullSyncedAt: ago(PATCH_MAX_AGE_MS) })],
    ["the chain is at its limit", snapshot({ patches: PATCH_MAX_CHAIN })],
    ["the clock went backwards", snapshot({ fullSyncedAt: ago(-60_000) })],
  ])("asks for a full copy when %s", (_, value) => {
    expect(acceptsPatch(value, NOW)).toBe(false);
  });
});
