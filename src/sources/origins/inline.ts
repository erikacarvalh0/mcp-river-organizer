import type { Store } from "../../store/index.js";
import type { Origin } from "./types.js";

/** The pasted list of an inline source is gone (deleted or never stored). */
export class InlineMissingError extends Error {
  readonly code = "inline_missing";

  constructor(readonly sourceId: string) {
    super(`The pasted list of source "${sourceId}" is missing.`);
    this.name = "InlineMissingError";
  }
}

/**
 * An inline origin: a list pasted in the chat. River keeps the only copy, as
 * the source's snapshot file (SPEC §3.2).
 */
export function inlineOrigin(store: Store, sourceId: string): Origin {
  return {
    kind: "inline",
    read: async () => {
      const content = await store.loadSnapshot(sourceId);
      if (content === null) throw new InlineMissingError(sourceId);
      return { content, via: "inline" };
    },
  };
}
