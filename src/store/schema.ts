import { z } from "zod";

export const SCHEMA_VERSION = 1;

const isoDate = z.iso.date();
const isoDateTime = z.iso.datetime();

/**
 * Keys of the custom validation issues raised here. Each custom issue carries
 * `params.key` (plus its variables) so the message can be translated later.
 */
export const ISSUE_KEYS = [
  "invalid_source_id",
  "duplicate_source_id",
  "write_back_required",
  "write_back_url_only",
] as const;
export type IssueKey = (typeof ISSUE_KEYS)[number];

function keyed(key: IssueKey, message: string) {
  return { message, params: { key } };
}

const sourceId = z
  .string()
  .refine(
    (id) => /^[a-z0-9][a-z0-9-]*$/.test(id),
    keyed("invalid_source_id", "use lowercase letters, digits and dashes"),
  );

const fileOrigin = z.object({ kind: z.literal("file"), path: z.string().min(1) });
const urlOrigin = z.object({ kind: z.literal("url"), url: z.url({ protocol: /^https?$/ }) });
const inlineOrigin = z.object({ kind: z.literal("inline") });

export const originSchema = z.discriminatedUnion("kind", [fileOrigin, urlOrigin, inlineOrigin]);

/** A list of tasks and where it comes from (spec §4). */
export const sourceSchema = z
  .object({
    id: sourceId,
    type: z.literal("list"),
    origin: originSchema,
    /** url origins only: who records "done" (spec §4.3). */
    writeBack: z.enum(["agent", "local"]).optional(),
  })
  .superRefine((source, ctx) => {
    if (source.origin.kind === "url" && !source.writeBack) {
      ctx.addIssue({
        code: "custom",
        path: ["writeBack"],
        ...keyed("write_back_required", 'url sources need writeBack: "agent" or "local"'),
      });
    }
    if (source.origin.kind !== "url" && source.writeBack) {
      ctx.addIssue({
        code: "custom",
        path: ["writeBack"],
        ...keyed("write_back_url_only", "writeBack only applies to url sources"),
      });
    }
  });

export const configSchema = z
  .object({
    version: z.literal(SCHEMA_VERSION),
    language: z.enum(["auto", "en", "pt-BR"]).default("auto"),
    cycle: z.object({
      lengthDays: z.int().min(1).max(365),
      startedAt: isoDate,
    }),
    sources: z.array(sourceSchema),
  })
  .superRefine((config, ctx) => {
    const seen = new Set<string>();
    config.sources.forEach((source, index) => {
      if (seen.has(source.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["sources", index, "id"],
          message: `duplicate source id "${source.id}"`,
          params: { key: "duplicate_source_id" satisfies IssueKey, id: source.id },
        });
      }
      seen.add(source.id);
    });
  });

const cycleRecord = z.object({
  startedAt: isoDate,
  endsAt: isoDate,
  /** taskId -> ISO timestamp of completion */
  completions: z.record(z.string(), isoDateTime).default({}),
  /**
   * Completions River found already done the first time it read their source.
   * They count in progress but not in the evening recap (spec §7).
   */
  preexisting: z.array(z.string()).optional(),
});

/** Metadata of the last content parsed for a url or inline source; the content is a separate file. */
const snapshotRecord = z.object({
  syncedAt: isoDateTime,
  via: z.enum(["fetch", "agent", "inline"]),
  contentHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  taskCount: z.int().min(0),
  doneIds: z.array(z.string()).default([]),
  /** The source's own version (a Claude Doc's revision), when the agent sent one. */
  version: z.string().min(1).max(200).optional(),
  /** When the agent last sent the full content; patches build on that copy. */
  fullSyncedAt: isoDateTime.optional(),
  /** Patches applied since that full copy. */
  patches: z.int().min(0).optional(),
});

export const stateSchema = z.object({
  version: z.literal(SCHEMA_VERSION),
  cycles: z.array(cycleRecord).default([]),
  lastCheckinAt: isoDateTime.optional(),
  snapshots: z.record(z.string(), snapshotRecord).default({}),
  /** taskId -> ISO timestamp: done marks kept only in River (spec §4.3). */
  localDone: z.record(z.string(), isoDateTime).default({}),
  /** Sources River has read at least once; a source not listed is read for the first time. */
  seenSources: z.array(z.string()).optional(),
  /** The task picked in an evening check-in to start the given day with (spec §7). */
  plannedTask: z.object({ taskId: z.string(), date: isoDate }).optional(),
});

export type Origin = z.infer<typeof originSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Config = z.infer<typeof configSchema>;
export type State = z.infer<typeof stateSchema>;
export type CycleRecord = State["cycles"][number];
export type Snapshot = State["snapshots"][string];

export function emptyState(): State {
  return { version: SCHEMA_VERSION, cycles: [], snapshots: {}, localDone: {} };
}
