import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ElicitResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { type Lang, t } from "../i18n/index.js";
import { renderHeader, renderProgress, renderTaskContext, taskLabel } from "../render/index.js";
import {
  addDays,
  collectTasks,
  projectProgress,
  todaysPriorities,
  today,
  type UpdateResult,
  updateTasks,
} from "../services/index.js";
import type { Task, UrlOriginOptions } from "../sources/index.js";
import type { Config, State } from "../store/index.js";
import { errorResult, textResult, type ToolContext, toolLanguage } from "./context.js";
import { runSetup } from "./setup.js";
import { languageInput, needsSyncText, renderProblems } from "./status.js";
import { agendaSections, isEvening, plannedLine } from "./agenda.js";
import { updateSections, writeBackSection } from "./update-tasks.js";

/** Most tasks offered in "Anything done?", in priority order. */
export const MAX_DONE_OPTIONS = 50;
/** Tasks offered in "Want to work on something now?". */
export const PICK_OPTIONS = 5;
/** The user may take a while to answer a form. */
const ELICIT_TIMEOUT_MS = 10 * 60 * 1000;
const NOT_NOW = "none";

export const checkinInput = {
  language: languageInput,
  scope: z
    .enum(["today", "week"])
    .optional()
    .describe('"week" when the user asks about the week: shows more priorities.'),
};

/** `river_checkin` (SPEC §7): status, "anything done?", then "want to work on something?". */
export function registerCheckin(
  server: McpServer,
  context: ToolContext,
  fetch?: UrlOriginOptions,
): void {
  server.registerTool(
    "river_checkin",
    {
      title: "River check-in",
      description:
        "The daily check-in: progress per project, today's priorities, then asks what was " +
        "done and what to work on next. Show the text to the user verbatim inside a code block.",
      inputSchema: checkinInput,
    },
    async ({ language, scope }) => {
      let lang: Lang = toolLanguage(language, null);
      try {
        const config = await context.store.loadConfig();
        lang = toolLanguage(language, config);
        // Not set up yet: run the setup flow instead (SPEC §7).
        if (!config) return runSetup(server, context, { language }, fetch);

        const collected = await collectTasks({
          store: context.store,
          clock: context.clock,
          config,
          state: await context.store.loadState(),
          fetch,
        });
        if (collected.needsSync.length > 0) return textResult(needsSyncText(collected, lang));

        const flow = new Checkin(server, context, config, lang, scope ?? "today");
        return textResult(await flow.run(collected.tasks, collected.state, collected.problems));
      } catch (error) {
        return errorResult(error, lang);
      }
    },
  );
}

class Checkin {
  private readonly day: string;
  private readonly now: string;

  constructor(
    private readonly server: McpServer,
    private readonly context: ToolContext,
    private readonly config: Config,
    private readonly lang: Lang,
    private readonly scope: "today" | "week",
  ) {
    this.day = today(context.clock);
    this.now = context.clock.now().toISOString();
  }

  async run(
    tasks: Task[],
    initial: State,
    problems: Parameters<typeof renderProblems>[0],
  ): Promise<string> {
    let state: State = { ...initial, lastCheckinAt: this.now };
    const { lang, scope } = this;
    const clock = this.context.clock;
    const evening = isEvening(clock);
    const tomorrow = addDays(this.day, 1);
    const header = renderHeader(clock, state.cycles.at(-1)!, this.day, lang);
    const planned = plannedLine(tasks, state, clock, lang);
    const top = planned ? [header, planned] : [header];
    const before = renderProgress(projectProgress(tasks, state), lang);
    const agenda = agendaSections(tasks, state, clock, lang, scope);
    const tail = problems.length > 0 ? [renderProblems(problems, lang)] : [];
    const open = todaysPriorities(tasks, state, this.day, MAX_DONE_OPTIONS).map((p) => p.task);

    try {
      if (open.length === 0) {
        const recap = evening ? agenda.slice(0, 1) : [];
        return [...top, before, ...recap, ` ${t("checkin.nothing_open", lang)}`, ...tail].join(
          "\n\n",
        );
      }
      if (!this.canElicit()) return this.fallback([...top, before, ...agenda], tail, open);

      // 1. Anything done? (in the evening: anything else done today?)
      const doneIds = await this.askDone(open, evening);
      if (doneIds === undefined) return this.fallback([...top, before, ...agenda], tail, open);
      let update: UpdateResult | undefined;
      if (doneIds.length > 0) {
        update = await updateTasks({
          store: this.context.store,
          config: this.config,
          state,
          tasks,
          taskIds: doneIds,
          done: true,
          now: this.now,
        });
        state = update.state;
        tasks = update.tasks;
      }

      // 2. Want to work on something now? (in the evening: tomorrow's first task?)
      const pickDay = evening ? tomorrow : this.day;
      const candidates = todaysPriorities(tasks, state, pickDay, PICK_OPTIONS).map((p) => p.task);
      const picked = candidates.length > 0 ? await this.askPick(candidates, evening) : undefined;
      if (picked && evening)
        state = { ...state, plannedTask: { taskId: picked.id, date: tomorrow } };

      const sections = [...top, renderProgress(projectProgress(tasks, state), lang)];
      if (update) sections.push(...updateSections(update, lang));
      sections.push(...agendaSections(tasks, state, clock, lang, scope), ...tail);
      if (picked && evening) {
        sections.push(` ${t("checkin.planned_saved", lang, { task: taskLabel(picked) })}`);
      } else if (picked) {
        const source = this.config.sources.find((s) => s.id === picked.sourceId);
        sections.push(renderTaskContext(picked, source, lang));
      }
      const writeBack = update && writeBackSection(update, lang);
      if (writeBack) sections.push(writeBack);
      return sections.join("\n\n");
    } finally {
      await this.context.store.saveState(state);
    }
  }

  private canElicit(): boolean {
    return this.server.server.getClientCapabilities()?.elicitation !== undefined;
  }

  /** The ids the user selected, `[]` for none, or `undefined` if the form failed. */
  private async askDone(open: Task[], evening: boolean): Promise<string[] | undefined> {
    const result = await this.elicit({
      message: t(evening ? "checkin.elicit_done_evening" : "checkin.elicit_done", this.lang),
      requestedSchema: {
        type: "object",
        properties: {
          done: {
            type: "array",
            title: t("checkin.field_done", this.lang),
            items: { anyOf: open.map((task) => ({ const: task.id, title: taskLabel(task) })) },
          },
        },
      },
    });
    if (result === undefined) return undefined;
    if (result.action !== "accept") return [];
    const valid = new Set(open.map((task) => task.id));
    const chosen = result.content?.done;
    return Array.isArray(chosen)
      ? chosen.filter((id): id is string => typeof id === "string" && valid.has(id))
      : [];
  }

  private async askPick(candidates: Task[], evening: boolean): Promise<Task | undefined> {
    const result = await this.elicit({
      message: t(evening ? "checkin.elicit_pick_evening" : "checkin.elicit_pick", this.lang),
      requestedSchema: {
        type: "object",
        properties: {
          task: {
            type: "string",
            title: t("checkin.field_pick", this.lang),
            oneOf: [
              ...candidates.map((task) => ({ const: task.id, title: taskLabel(task) })),
              { const: NOT_NOW, title: t("checkin.not_now", this.lang) },
            ],
          },
        },
        required: ["task"],
      },
    });
    if (result?.action !== "accept") return undefined;
    return candidates.find((task) => task.id === result.content?.task);
  }

  private async elicit(
    params: Parameters<McpServer["server"]["elicitInput"]>[0],
  ): Promise<ElicitResult | undefined> {
    try {
      return await this.server.server.elicitInput(params, { timeout: ELICIT_TIMEOUT_MS });
    } catch {
      return undefined;
    }
  }

  /** Without forms: the numbered list, and instructions for the agent to ask instead (§7). */
  private fallback(head: string[], tail: string[], open: Task[]): string {
    const width = String(open.length).length;
    const list = [
      ` ${t("checkin.open_tasks", this.lang)}`,
      ...open.map((task, i) => `  ${String(i + 1).padStart(width)}. ${taskLabel(task)}`),
    ].join("\n");
    const ids = JSON.stringify(
      { tasks: open.map((task, i) => ({ n: i + 1, id: task.id })) },
      null,
      2,
    );
    return [...head, list, ...tail, `${t("checkin.fallback", this.lang)}\n\n${ids}`].join("\n\n");
  }
}
