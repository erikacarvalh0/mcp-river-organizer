import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Lang, t } from "../i18n/index.js";
import { shortDate } from "../render/index.js";
import { addDays, cycleDay, restartCycle, rollCycles, today } from "../services/index.js";
import { errorResult, textResult, type ToolContext, toolLanguage } from "./context.js";
import { languageInput } from "./status.js";

/** `river_set_cycle` (SPEC §6.2, §5): changes the cycle length, now or from the next cycle. */
export function registerSetCycle(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "river_set_cycle",
    {
      title: "Set River's cycle",
      description:
        "Changes how many days a cycle lasts (7, 15, 30 or any number from 1 to 365). " +
        "The new length applies from the next cycle, or from today with restartNow.",
      inputSchema: {
        lengthDays: z.int().min(1).max(365).describe("Days per cycle."),
        restartNow: z
          .boolean()
          .optional()
          .describe("Start a new cycle today instead of waiting for the current one to end."),
        language: languageInput,
      },
    },
    async ({ lengthDays, restartNow, language }) => {
      let lang: Lang = toolLanguage(language, null);
      try {
        const config = await context.store.loadConfig();
        lang = toolLanguage(language, config);
        if (!config) return textResult(t("error.not_set_up", lang), true);

        const day = today(context.clock);
        let state = rollCycles(await context.store.loadState(), config.cycle, day).state;
        if (restartNow) state = restartCycle(state, lengthDays, day);
        const current = state.cycles.at(-1)!;

        await context.store.saveConfig({
          ...config,
          cycle: { lengthDays, startedAt: restartNow ? day : config.cycle.startedAt },
        });
        await context.store.saveState(state);

        const position = cycleDay(current, day);
        const vars = {
          count: lengthDays,
          day: position.day,
          length: position.length,
          // endsAt is exclusive: the last day is the one before.
          ends: shortDate(addDays(current.endsAt, -1), lang),
        };
        return textResult(t(restartNow ? "cycle.restarted" : "cycle.next", lang, vars));
      } catch (error) {
        return errorResult(error, lang);
      }
    },
  );
}
