import { readFile } from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { type Lang, t } from "../i18n/index.js";
import { BANNER, cleanText, shortDate } from "../render/index.js";
import {
  addDays,
  interpretSources,
  rollCycles,
  type SourceEntry,
  syncSnapshot,
  today,
  toSources,
} from "../services/index.js";
import {
  ListParseError,
  type NeedsSync,
  type ParseWarning,
  parseList,
  readUrl,
  type Task,
  type UrlOriginOptions,
} from "../sources/index.js";
import { type Config, emptyState, expandHome, type Source, type State } from "../store/index.js";
import { errorResult, textResult, type ToolContext, toolLanguage } from "./context.js";
import { languageInput } from "./status.js";

const ELICIT_TIMEOUT_MS = 10 * 60 * 1000;

export const setupInput = {
  language: languageInput,
  sources: z
    .string()
    .max(2 * 1024 * 1024)
    .optional()
    .describe(
      "Where the user's tasks are: links or file paths, one per line, or a pasted Markdown list. " +
        "Leave out to let River ask the user with a form.",
    ),
  canWriteBack: z
    .boolean()
    .optional()
    .describe("For links: may River ask you to check tasks off in the source? Default false."),
  cycleDays: z.int().min(1).max(365).optional().describe("Cycle length in days. Default 7."),
};

export interface SetupArgs {
  language?: string;
  sources?: string;
  canWriteBack?: boolean;
  cycleDays?: number;
}

interface Answers {
  sources: string;
  canWriteBack: boolean;
  cycleDays: number;
}

/** `river_setup` (SPEC §8): asks where the tasks are and how long a cycle is, then saves. */
export function registerSetup(
  server: McpServer,
  context: ToolContext,
  fetch?: UrlOriginOptions,
): void {
  server.registerTool(
    "river_setup",
    {
      title: "Set up River",
      description:
        "Sets River up, or reconfigures it: where the user's tasks are (links, file paths or a " +
        "pasted list) and how many days a cycle lasts. Asks the user with a form when it can; " +
        "otherwise collect the answers yourself and pass them in.",
      inputSchema: setupInput,
    },
    (args) => runSetup(server, context, args, fetch),
  );
}

/** The setup flow; `river_checkin` runs it too when River isn't set up yet. */
export async function runSetup(
  server: McpServer,
  context: ToolContext,
  args: SetupArgs,
  fetch?: UrlOriginOptions,
): Promise<CallToolResult> {
  let lang: Lang = toolLanguage(args.language, null);
  try {
    const previous = await context.store.loadConfig();
    lang = toolLanguage(args.language, previous);

    const answers = await gather(server, args, lang);
    if (answers === "cancelled") return textResult(t("setup.cancelled", lang));
    if (answers === "ask_agent")
      return textResult(`${welcome(lang)}\n\n${t("setup.ask_agent", lang)}`);
    if (answers === "custom_missing") return textResult(t("setup.custom_missing", lang), true);

    const entries = await interpretSources(answers.sources);
    if (entries.length === 0) return textResult(t("setup.no_sources", lang), true);
    const invalid = entries.filter((e) => e.kind === "invalid");
    if (invalid.length > 0) return textResult(invalidText(invalid, lang), true);

    const day = today(context.clock);
    const now = context.clock.now().toISOString();
    const pairs = toSources(entries, answers.canWriteBack);
    const config: Config = {
      version: 1,
      language: args.language ? lang : (previous?.language ?? "auto"),
      cycle: {
        lengthDays: answers.cycleDays,
        startedAt: previous?.cycle.startedAt ?? day,
      },
      sources: pairs.map((p) => p.source),
    };

    let state: State = rollCycles(
      previous ? await context.store.loadState() : emptyState(),
      config.cycle,
      day,
    ).state;
    const cycleStart = state.cycles.at(-1)!.startedAt;
    const reports: Report[] = [];
    const snapshots: [string, string][] = [];
    const failed: string[] = [];

    for (const { source, entry } of pairs) {
      const read = await readEntry(source, entry, cycleStart, fetch);
      if (read === "no_list") {
        failed.push(source.id);
        continue;
      }
      if ("needsSync" in read) {
        reports.push({ source, needsSync: read.needsSync });
        continue;
      }
      if (read.snapshot !== undefined) {
        const synced = syncSnapshot({
          state,
          sourceId: source.id,
          content: read.snapshot,
          via: source.origin.kind === "inline" ? "inline" : "fetch",
          now,
          confirm: true,
        });
        if (synced.status === "saved") state = synced.state;
        snapshots.push([source.id, read.snapshot]);
      }
      reports.push({ source, tasks: read.tasks, warnings: read.warnings });
    }
    if (failed.length > 0) {
      const lines = failed.map((id) => `  ⚠ ${t("setup.invalid.no_list", lang, { text: id })}`);
      return textResult([t("setup.invalid_header", lang), ...lines].join("\n"), true);
    }

    await context.store.saveConfig(config);
    for (const [sourceId, content] of snapshots)
      await context.store.saveSnapshot(sourceId, content);
    await context.store.saveState(state);
    return textResult(summary(config, state, reports, lang));
  } catch (error) {
    return errorResult(error, lang);
  }
}

async function gather(
  server: McpServer,
  args: SetupArgs,
  lang: Lang,
): Promise<Answers | "cancelled" | "ask_agent" | "custom_missing"> {
  if (args.sources !== undefined) {
    return {
      sources: args.sources,
      canWriteBack: args.canWriteBack ?? false,
      cycleDays: args.cycleDays ?? 7,
    };
  }
  if (server.server.getClientCapabilities()?.elicitation === undefined) return "ask_agent";

  let result;
  try {
    result = await server.server.elicitInput(
      {
        message: t("setup.elicit", lang),
        requestedSchema: {
          type: "object",
          properties: {
            sources: {
              type: "string",
              title: t("setup.field_sources", lang),
              description: t("setup.field_sources_help", lang),
            },
            cycle: {
              type: "string",
              title: t("setup.field_cycle", lang),
              oneOf: [
                ...[7, 15, 30].map((n) => ({
                  const: String(n),
                  title: t("setup.cycle_option", lang, { count: n }),
                })),
                { const: "custom", title: t("setup.cycle_custom", lang) },
              ],
              default: "7",
            },
            customDays: {
              type: "integer",
              title: t("setup.field_custom", lang),
              minimum: 1,
              maximum: 365,
            },
            canWriteBack: {
              type: "boolean",
              title: t("setup.field_write_back", lang),
              default: false,
            },
          },
          required: ["sources", "cycle"],
        },
      },
      { timeout: ELICIT_TIMEOUT_MS },
    );
  } catch {
    return "ask_agent";
  }
  if (result.action !== "accept") return "cancelled";

  const content = result.content ?? {};
  const cycle = String(content.cycle ?? "7");
  const custom = Number(content.customDays);
  const cycleDays = cycle === "custom" ? custom : Number(cycle);
  if (!Number.isInteger(cycleDays) || cycleDays < 1 || cycleDays > 365) return "custom_missing";
  return {
    sources: typeof content.sources === "string" ? content.sources : "",
    canWriteBack: content.canWriteBack === true,
    cycleDays,
  };
}

type Read =
  | { tasks: Task[]; warnings: ParseWarning[]; snapshot?: string }
  | { needsSync: NeedsSync }
  | "no_list";

async function readEntry(
  source: Source,
  entry: SourceEntry,
  cycleStart: string,
  fetch?: UrlOriginOptions,
): Promise<Read> {
  let content: string;
  let snapshot = false;
  switch (entry.kind) {
    case "file":
      content = await readFile(expandHome(entry.path), "utf8");
      break;
    case "inline":
      content = entry.content;
      snapshot = true;
      break;
    case "url": {
      const read = await readUrl(source.id, entry.url, fetch);
      if ("needsSync" in read) return read;
      content = read.content;
      snapshot = true;
      break;
    }
    case "invalid":
      return "no_list";
  }
  try {
    const parsed = parseList(content, source.id, cycleStart);
    return snapshot ? { ...parsed, snapshot: content } : parsed;
  } catch (error) {
    if (error instanceof ListParseError) return "no_list";
    throw error;
  }
}

interface Report {
  source: Source;
  tasks?: Task[];
  warnings?: ParseWarning[];
  needsSync?: NeedsSync;
}

function welcome(lang: Lang): string {
  return `${BANNER}\n\n ${t("setup.welcome", lang)}`;
}

function invalidText(entries: SourceEntry[], lang: Lang): string {
  const lines = entries.map((entry) =>
    entry.kind === "invalid"
      ? `  ⚠ ${t(`setup.invalid.${entry.reason}`, lang, { text: cleanText(entry.text) })}`
      : "",
  );
  return [t("setup.invalid_header", lang), ...lines].join("\n");
}

function summary(config: Config, state: State, reports: Report[], lang: Lang): string {
  const lines = [` ${t("setup.sources", lang)}`];
  for (const { source, tasks, warnings, needsSync } of reports) {
    if (needsSync) {
      lines.push(`  … ${t("setup.source_pending", lang, { id: source.id })}`);
      continue;
    }
    lines.push(`  ✓ ${t("setup.source_tasks", lang, { id: source.id, count: tasks!.length })}`);
    const perProject = new Map<string, number>();
    for (const task of tasks!)
      perProject.set(task.project, (perProject.get(task.project) ?? 0) + 1);
    lines.push(
      `    ${[...perProject].map(([project, n]) => `${cleanText(project)} ${n}`).join(" · ")}`,
    );
    for (const w of warnings ?? []) {
      lines.push(
        `    ⚠ ${t(`warning.${w.code}`, lang, { line: w.line, text: cleanText(w.text) })}`,
      );
    }
  }

  const cycle = state.cycles.at(-1)!;
  const sections = [
    welcome(lang),
    lines.join("\n"),
    ` ${t("setup.cycle", lang, {
      count: config.cycle.lengthDays,
      start: shortDate(cycle.startedAt, lang),
      end: shortDate(addDays(cycle.endsAt, -1), lang),
    })}`,
    ` ${t("setup.done", lang)}`,
  ];
  const pending = reports.flatMap((r) => (r.needsSync ? [r.needsSync] : []));
  if (pending.length > 0) {
    sections.push(
      `${t("status.needs_sync", lang)}\n\n${JSON.stringify({ needsSync: pending }, null, 2)}`,
    );
  }
  return sections.join("\n\n");
}
