import type { Message } from "../types.js";

/** English messages. This file defines the set of keys; every other locale must match it. */
export const en = {
  "error.invalid_json":
    "{file} is not valid JSON ({detail}). Fix or delete the file, then try again.",
  "error.unsupported_version":
    "{file} was written by a newer river-organizer (format v{found}; this version reads up to v{supported}). Update river-organizer.",
  "error.invalid_schema": {
    one: "{file} has 1 problem:",
    other: "{file} has {count} problems:",
  },
  "error.file_untouched": "River did not change this file.",
  "issue.invalid_source_id": "use lowercase letters, digits and dashes",
  "issue.duplicate_source_id": 'the source id "{id}" is already in use',
  "issue.write_back_required": 'link sources need writeBack: "agent" or "local"',
  "issue.write_back_url_only": "writeBack only applies to link sources",
  "path.root": "(whole file)",
} satisfies Record<string, Message>;

export type MessageKey = keyof typeof en;
