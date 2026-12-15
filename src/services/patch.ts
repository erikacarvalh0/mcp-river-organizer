import type { Snapshot } from "../store/index.js";

/** A full copy is required once the last one is this old (SPEC §4.1). */
export const PATCH_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** A full copy is required after this many patches in a row (SPEC §4.1). */
export const PATCH_MAX_CHAIN = 20;
/** Most edits in one patch; more than this is a full sync's job. */
export const PATCH_MAX_EDITS = 64;

/** One replacement in River's copy: `old` must occur exactly once when it is applied. */
export interface Edit {
  old: string;
  new: string;
}

export type PatchResult =
  | { ok: true; content: string }
  | { ok: false; code: "edit_not_found"; index: number }
  | { ok: false; code: "edit_ambiguous"; index: number; count: number };

/**
 * True when River takes a patch against this snapshot instead of the full
 * content: it has a version, comes from a full copy less than a day old, and
 * fewer than PATCH_MAX_CHAIN patches were applied on top of that copy. The
 * limits bound how long a change the agent missed in a patch can go unseen.
 */
export function acceptsPatch(snapshot: Snapshot | undefined, now: Date): boolean {
  if (snapshot?.version === undefined || snapshot.fullSyncedAt === undefined) return false;
  const age = now.getTime() - Date.parse(snapshot.fullSyncedAt);
  return age >= 0 && age < PATCH_MAX_AGE_MS && (snapshot.patches ?? 0) < PATCH_MAX_CHAIN;
}

/**
 * Applies `edits` in order, each to the result of the ones before it. All or
 * nothing: the first edit whose `old` text is missing or occurs more than once
 * stops the patch, and the content is returned untouched. Line endings are
 * compared as `\n`, so a CRLF copy matches an LF edit.
 */
export function applyEdits(content: string, edits: readonly Edit[]): PatchResult {
  let result = lf(content);
  for (const [index, edit] of edits.entries()) {
    const old = lf(edit.old);
    const count = occurrences(result, old);
    if (count === 0) return { ok: false, code: "edit_not_found", index };
    if (count > 1) return { ok: false, code: "edit_ambiguous", index, count };
    const at = result.indexOf(old);
    result = result.slice(0, at) + lf(edit.new) + result.slice(at + old.length);
  }
  return { ok: true, content: result };
}

function lf(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** Occurrences of a non-empty `needle`, overlapping ones included: when in doubt, ambiguous. */
function occurrences(haystack: string, needle: string): number {
  if (needle === "") return 0;
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    count++;
  }
  return count;
}
