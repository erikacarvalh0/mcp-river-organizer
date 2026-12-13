import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Lang, t } from "../i18n/index.js";
import { renderHeader, renderProgress } from "../render/index.js";
import {
  type Collected,
  collectTasks,
  projectProgress,
  type SourceProblem,
  today,
} from "../services/index.js";
import type { UrlOriginOptions } from "../sources/index.js";
import { agendaSections, plannedLine } from "./agenda.js";
import { errorResult, textResult, type ToolContext, toolLanguage } from "./context.js";

export const languageInput = z
  .string()
  .optional()
  .describe('Language of the user\'s message: "pt-BR" or "en".');

/** `river_status` (SPEC §6.2): banner, progress and priorities, with no questions asked. */
export function registerStatus(
  server: McpServer,
  context: ToolContext,
  fetch?: UrlOriginOptions,
): void {
  server.registerTool(
    "river_status",
    {
      title: "River status",
      description:
        "Shows River's banner, the progress of each project in the current cycle and " +
        "today's priorities. Read-only: it asks nothing. Show the text to the user verbatim " +
        "inside a code block.",
      inputSchema: { language: languageInput },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ language }) => {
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
        return textResult(renderStatus(collected, context, lang));
      } catch (error) {
        return errorResult(error, lang);
      }
    },
  );
}

export function needsSyncText(collected: Collected, lang: Lang): string {
  return `${t("status.needs_sync", lang)}\n\n${JSON.stringify({ needsSync: collected.needsSync }, null, 2)}`;
}

function renderStatus(collected: Collected, context: ToolContext, lang: Lang): string {
  const { tasks, state, problems } = collected;
  const { clock } = context;
  const planned = plannedLine(tasks, state, clock, lang);
  const sections = [
    renderHeader(clock, state.cycles.at(-1)!, today(clock), lang),
    ...(planned ? [planned] : []),
    renderProgress(projectProgress(tasks, state), lang),
    ...agendaSections(tasks, state, clock, lang),
  ];
  if (problems.length > 0) sections.push(renderProblems(problems, lang));
  return sections.join("\n\n");
}

export function renderProblems(problems: SourceProblem[], lang: Lang): string {
  const lines = problems.map(({ sourceId, code, count, previous }) => {
    const vars = { id: sourceId, count: count ?? 0, previous: previous ?? 0 };
    return `  ⚠ ${t(`source.${code}`, lang, vars)}`;
  });
  return [` ${t("status.problems", lang)}`, ...lines].join("\n");
}
