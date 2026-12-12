import { z } from "zod";

export const SCHEMA_VERSION = 1;

const isoDate = z.iso.date();
const isoDateTime = z.iso.datetime();

/**
 * Keys of the custom validation issues raised here. Each custom issue carries
 * `params.key` (plus its variables) so the message can be translated later.
 */
export type IssueKey = "invalid_source_id" | "not_claude_artifact" | "duplicate_source_id";

function keyed(key: IssueKey, message: string) {
  return { message, params: { key } };
}

const sourceId = z
  .string()
  .refine(
    (id) => /^[a-z0-9][a-z0-9-]*$/.test(id),
    keyed("invalid_source_id", "use lowercase letters, digits and dashes"),
  );

const markdownSource = z.object({
  id: sourceId,
  type: z.literal("markdown"),
  path: z.string().min(1),
});

const claudeDocSource = z.object({
  id: sourceId,
  type: z.literal("claude-doc"),
  url: z
    .url()
    .refine(
      (url) => /^https:\/\/claude\.ai\/(code\/)?artifact\//.test(url),
      keyed("not_claude_artifact", "must be a claude.ai artifact link"),
    ),
});

export const sourceSchema = z.discriminatedUnion("type", [markdownSource, claudeDocSource]);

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
});

const snapshotRecord = z.object({
  syncedAt: isoDateTime,
  doneIds: z.array(z.string()).default([]),
});

export const stateSchema = z.object({
  version: z.literal(SCHEMA_VERSION),
  cycles: z.array(cycleRecord).default([]),
  lastCheckinAt: isoDateTime.optional(),
  snapshots: z.record(z.string(), snapshotRecord).default({}),
});

export type Source = z.infer<typeof sourceSchema>;
export type Config = z.infer<typeof configSchema>;
export type State = z.infer<typeof stateSchema>;

export function emptyState(): State {
  return { version: SCHEMA_VERSION, cycles: [], snapshots: {} };
}
