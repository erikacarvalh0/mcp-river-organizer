import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Lang, t } from "../i18n/index.js";
import { cleanText } from "../render/index.js";
import {
  renewSnapshot,
  rollCycles,
  type SyncResult,
  syncSnapshot,
  today,
} from "../services/index.js";
import type { Task } from "../sources/index.js";
import { type ToolContext, errorResult, textResult, toolLanguage } from "./context.js";

export const syncSourceInput = {
  sourceId: z.string().describe("The id of a url or inline source, as given in needsSync."),
  content: z
    .string()
    .max(2 * 1024 * 1024)
    .optional()
    .describe(
      "The source's full content as Markdown, verbatim: every heading and list item. " +
        "Leave it out only when `version` equals the `lastVersion` from needsSync.",
    ),
  version: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("The source's own version or revision (a Claude Doc's rev), when it shows one."),
  confirm: z
    .boolean()
    .optional()
    .describe("Set to true, after checking with the user, to accept a large change in task count."),
};

/** `river_sync_source` (SPEC §6.2): stores fresh content of a url or inline source. */
export function registerSyncSource(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "river_sync_source",
    {
      title: "Sync a River source",
      description:
        "Stores the current content of a url or inline task source, as Markdown. " +
        "Call it when another River tool returns needsSync, with the content copied verbatim. " +
        "When the source's version equals needsSync's lastVersion, send the version alone.",
      inputSchema: syncSourceInput,
    },
    async ({ sourceId, content, version, confirm }) => {
      let lang: Lang = "en";
      try {
        const config = await context.store.loadConfig();
        lang = toolLanguage(undefined, config);
        if (!config) return textResult(t("error.not_set_up", lang), true);

        const source = config.sources.find((s) => s.id === sourceId);
        if (!source) return textResult(t("error.unknown_source", lang, { id: sourceId }), true);
        if (source.origin.kind === "file") {
          return textResult(t("error.not_syncable", lang, { id: sourceId }), true);
        }

        const now = context.clock.now();
        const rolled = rollCycles(
          await context.store.loadState(),
          config.cycle,
          today(context.clock),
        );
        if (content === undefined) {
          const renewed =
            version === undefined
              ? undefined
              : renewSnapshot(rolled.state, sourceId, version, now.toISOString());
          if (!renewed || (await context.store.loadSnapshot(sourceId)) === null) {
            return textResult(t("sync.content_required", lang, { id: sourceId }), true);
          }
          await context.store.saveState(renewed);
          return textResult(t("sync.unchanged", lang, { id: sourceId }));
        }
        const result = syncSnapshot({
          state: rolled.state,
          sourceId,
          content,
          via: source.origin.kind === "inline" ? "inline" : "agent",
          now: now.toISOString(),
          confirm: confirm ?? false,
          ...(version === undefined ? {} : { version }),
        });
        if (result.status === "drift") {
          return textResult(
            t("sync.drift", lang, {
              id: sourceId,
              count: result.newCount,
              previous: result.previousCount,
            }),
            true,
          );
        }
        await context.store.saveSnapshot(sourceId, content);
        await context.store.saveState(result.state);
        return textResult(summary(sourceId, result, lang));
      } catch (error) {
        return errorResult(error, lang);
      }
    },
  );
}

function summary(sourceId: string, result: Extract<SyncResult, { status: "saved" }>, lang: Lang) {
  const { tasks, warnings } = result.parsed;
  const done = tasks.filter((task) => task.done).length;
  const lines = [t("sync.saved", lang, { id: sourceId, count: tasks.length, done })];

  const perProject = new Map<string, number>();
  for (const task of tasks) perProject.set(task.project, (perProject.get(task.project) ?? 0) + 1);
  for (const [project, count] of perProject) lines.push(`  • ${cleanText(project)}: ${count}`);

  if (result.completed.length > 0) {
    lines.push(t("sync.completed", lang, { count: result.completed.length }));
    lines.push(...result.completed.map((task: Task) => `  ✓ ${cleanText(task.text)}`));
  }
  if (result.reopened.length > 0) {
    lines.push(t("sync.reopened", lang, { count: result.reopened.length }));
    lines.push(...result.reopened.map((task: Task) => `  ○ ${cleanText(task.text)}`));
  }
  if (warnings.length > 0) {
    lines.push(t("sync.warnings", lang));
    lines.push(
      ...warnings.map(
        (w) => `  ⚠ ${t(`warning.${w.code}`, lang, { line: w.line, text: cleanText(w.text) })}`,
      ),
    );
  }
  return lines.join("\n");
}
