/** Why River could not read a url itself and needs the agent to send the content. */
export type NeedsSyncReason = "not_text" | "http_status" | "too_large" | "timeout" | "network";

/** Asks the agent to read a url with its own tools and call `river_sync_source` (SPEC §4.1). */
export interface NeedsSync {
  sourceId: string;
  url: string;
  reason: NeedsSyncReason;
  /** HTTP status, for `http_status`. */
  status?: number;
  /** The version of River's current copy, when known: the same version needs no content. */
  lastVersion?: string;
  /** River takes `edits` against its copy at `lastVersion` instead of the full content. */
  acceptsPatch?: boolean;
  /** What the agent must do, in English: the agent reads it, not the user. */
  instructions: string;
}

export type ReadResult =
  { content: string; via: "file" | "fetch" | "inline" } | { needsSync: NeedsSync };

/**
 * Where a source's list comes from (SPEC §4.4). Writing "done" back lives in
 * `services/update.ts`, which handles every origin in one place.
 */
export interface Origin {
  kind: "file" | "url" | "inline";
  read(): Promise<ReadResult>;
}
