import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Lang, t } from "../i18n/index.js";
import { renderProgress, taskLabel } from "../render/index.js";
import {
  collectTasks,
  projectProgress,
  type UpdateOutcome,
  type UpdateResult,
  updateTasks,
} from "../services/index.js";
import type { UrlOriginOptions } from "../sources/index.js";
import { errorResult, textResult, type ToolContext, toolLanguage } from "./context.js";
import { languageInput, needsSyncText } from "./status.js";

export const updateTasksInput = {
  taskIds: z.array(z.string()).min(1).max(200).describe("Ids of the tasks to change."),
  done: z.boolean().describe("true marks the tasks as done, false as open."),
  writeBackFailed: z
    .boolean()
    .optional()
    .describe(
      "Set to true, with the same taskIds and done, when you could not apply a writeBack " +
        "change to the source: River undoes the change on its side.",
    ),
  language: languageInput,
};

const OUTCOME_KEYS = {
  done: "update.done",
  undone: "update.undone",
  rolled_back: "update.rolled_back",
  unchanged: "update.unchanged",
} as const satisfies Record<UpdateOutcome, string>;

/** `river_update_tasks` (SPEC §6.2): marks tasks done or open, per §4.3. */
export function registerUpdateTasks(
  server: McpServer,
  context: ToolContext,
  fetch?: UrlOriginOptions,
): void {
  server.registerTool(
    "river_update_tasks",
    {
      title: "Mark River tasks",
      description:
        "Marks tasks as done or open. If the result has a writeBack block, apply every " +
        "change to the source with your own tools before replying; if one fails, call " +
        "this tool again with writeBackFailed: true.",
      inputSchema: updateTasksInput,
    },
    async ({ taskIds, done, writeBackFailed, language }) => {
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

        const result = await updateTasks({
          store: context.store,
          config,
          state: collected.state,
          tasks: collected.tasks,
          taskIds,
          done,
          writeBackFailed,
          now: context.clock.now().toISOString(),
        });
        await context.store.saveState(result.state);
        const nothingChanged = result.changed.length === 0;
        return textResult(render(result, lang), nothingChanged);
      } catch (error) {
        return errorResult(error, lang);
      }
    },
  );
}

function render(result: UpdateResult, lang: Lang): string {
  const sections = updateSections(result, lang);
  if (result.changed.some((c) => c.outcome !== "unchanged")) {
    sections.push(renderProgress(projectProgress(result.tasks, result.state), lang));
  }
  const writeBack = writeBackSection(result, lang);
  if (writeBack) sections.push(writeBack);
  return sections.join("\n\n");
}

/** What changed and what didn't, one section per outcome. */
export function updateSections(result: UpdateResult, lang: Lang): string[] {
  const sections: string[] = [];
  for (const outcome of Object.keys(OUTCOME_KEYS) as UpdateOutcome[]) {
    const items = result.changed.filter((c) => c.outcome === outcome).map((c) => c.task);
    if (items.length === 0) continue;
    const icon = outcome === "done" ? "✓" : "○";
    sections.push(
      [
        ` ${t(OUTCOME_KEYS[outcome], lang, { count: items.length })}`,
        ...items.map((task) => `  ${icon} ${taskLabel(task)}`),
      ].join("\n"),
    );
  }
  if (result.problems.length > 0) {
    sections.push(
      [
        ` ${t("update.problems", lang)}`,
        ...result.problems.map(({ taskId, task, code }) => {
          const text = t(`task.${code}`, lang, { id: taskId });
          return `  ⚠ ${task ? `${taskLabel(task)}: ${text}` : text}`;
        }),
      ].join("\n"),
    );
  }
  return sections;
}

/** The writeBack block with its instructions for the agent, if there is one. */
export function writeBackSection(result: UpdateResult, lang: Lang): string | undefined {
  if (result.writeBack.length === 0) return undefined;
  return `${t("update.write_back", lang)}\n\n${JSON.stringify({ writeBack: result.writeBack }, null, 2)}`;
}
