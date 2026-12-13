import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Lang, t } from "../i18n/index.js";
import { renderTaskContext } from "../render/index.js";
import { collectTasks } from "../services/index.js";
import type { UrlOriginOptions } from "../sources/index.js";
import { errorResult, textResult, type ToolContext, toolLanguage } from "./context.js";
import { languageInput, needsSyncText } from "./status.js";

/** `river_pick_task` (SPEC §6.2): the context of the task the user chose to work on. */
export function registerPickTask(
  server: McpServer,
  context: ToolContext,
  fetch?: UrlOriginOptions,
): void {
  server.registerTool(
    "river_pick_task",
    {
      title: "Pick a River task",
      description:
        "Returns everything River knows about one task (project, group, due date, priority, " +
        "source, notes) so you can start working on it with the user.",
      inputSchema: {
        taskId: z.string().describe("The id of the task the user chose."),
        language: languageInput,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ taskId, language }) => {
      let lang: Lang = toolLanguage(language, null);
      try {
        const config = await context.store.loadConfig();
        lang = toolLanguage(language, config);
        if (!config) return textResult(t("error.not_set_up", lang), true);

        const collected = await collectTasks({
          store: context.store,
          clock: context.clock,
          config,
          state: await context.store.loadState(),
          fetch,
        });
        if (collected.needsSync.length > 0) return textResult(needsSyncText(collected, lang));
        await context.store.saveState(collected.state);

        const task = collected.tasks.find((candidate) => candidate.id === taskId);
        if (!task) return textResult(t("task.unknown_task", lang, { id: taskId }), true);
        const source = config.sources.find((s) => s.id === task.sourceId);
        return textResult(renderTaskContext(task, source, lang));
      } catch (error) {
        return errorResult(error, lang);
      }
    },
  );
}
