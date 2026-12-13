import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  type ElicitRequest,
  ElicitRequestSchema,
  type ElicitResult,
} from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "../../src/server.js";
import { findCompletion, fixedClock } from "../../src/services/index.js";
import { parseList } from "../../src/sources/index.js";
import { type Config, Store } from "../../src/store/index.js";

const CLOCK = fixedClock("2026-12-09T12:00:00Z", "America/Sao_Paulo");
const OFFLINE = "http://127.0.0.1:1/doc";
const DOC = [
  "# Doc",
  "",
  "## work",
  "### Launch — urgente",
  "- [ ] Deploy to production",
  "  Needs the DNS records first.",
  "- [x] Buy the domain",
  "",
  "## home",
  "- [ ] Fix the sink (até 09/12)",
  "- [ ] Water the plants",
  "",
].join("\n");

const CONFIG: Config = {
  version: 1,
  language: "en",
  cycle: { lengthDays: 7, startedAt: "2026-12-07" },
  sources: [{ id: "doc", type: "list", origin: { kind: "url", url: OFFLINE }, writeBack: "agent" }],
};
const TASK: Record<string, string> = Object.fromEntries(
  parseList(DOC, "doc", "2026-12-07").tasks.map((task) => [task.text, task.id]),
);

let home: string;
let store: Store;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "river-checkin-"));
  store = new Store(home);
  await store.saveConfig(CONFIG);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

type Answer = ElicitResult | Error;

/** Calls a tool from a client that answers forms with `answers`, in order. */
async function call(name: string, args: Record<string, unknown>, answers?: Answer[]) {
  const server = createServer({ home, clock: CLOCK, fetch: { timeoutMs: 500 } });
  const client = new Client(
    { name: "test", version: "0.0.0" },
    answers ? { capabilities: { elicitation: { form: {} } } } : {},
  );
  const asked: ElicitRequest["params"][] = [];
  if (answers) {
    client.setRequestHandler(ElicitRequestSchema, async (request) => {
      asked.push(request.params);
      const answer = answers.shift() ?? { action: "cancel" };
      if (answer instanceof Error) throw answer;
      return answer;
    });
  }
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  const text = (result.content as { text: string }[])[0]!.text;
  return { text, isError: result.isError === true, asked };
}

const seed = () => call("river_sync_source", { sourceId: "doc", content: DOC });
const BANNER_END = "/_____/   U |_|  |_| \\_/ \\___|_|\n\n";
const afterBanner = (text: string) => text.slice(text.indexOf(BANNER_END) + BANNER_END.length);

describe("river_checkin with forms", () => {
  it("asks what was done, applies it, then offers what to work on", async () => {
    await seed();
    const { text, asked } = await call("river_checkin", {}, [
      { action: "accept", content: { done: [TASK["Fix the sink"]!] } },
      { action: "accept", content: { task: TASK["Deploy to production"]! } },
    ]);

    expect(asked).toHaveLength(2);
    expect(asked[0]).toMatchObject({
      message: "Anything done? Select the tasks you finished.",
      requestedSchema: {
        properties: {
          done: {
            type: "array",
            items: {
              anyOf: [
                { const: TASK["Fix the sink"], title: "[home] Fix the sink" },
                { const: TASK["Deploy to production"], title: "[work] Deploy to production" },
                { const: TASK["Water the plants"], title: "[home] Water the plants" },
              ],
            },
          },
        },
      },
    });
    expect(asked[1]).toMatchObject({
      message: "Want to work on something now?",
      requestedSchema: {
        properties: {
          task: {
            oneOf: [
              { const: TASK["Deploy to production"], title: "[work] Deploy to production" },
              { const: TASK["Water the plants"], title: "[home] Water the plants" },
              { const: "none", title: "Not now" },
            ],
          },
        },
        required: ["task"],
      },
    });

    const body = afterBanner(text);
    expect(body.slice(0, body.indexOf("Apply these changes"))).toBe(
      [
        " Good morning! Here's your cycle (day 3 of 7):",
        "",
        " ◐ work   ██████████░░░░░░░░░░   50%",
        " ◐ home   ██████████░░░░░░░░░░   50%",
        "",
        " Marked as done (1):",
        "  ✓ [home] Fix the sink",
        "",
        " Today's priorities",
        "  1. [work] Deploy to production   !1",
        "  2. [home] Water the plants",
        "",
        " Let's work on: [work] Deploy to production",
        "  Group: Launch",
        "  Priority: !1",
        `  Source: doc (${OFFLINE})`,
        "  Notes:",
        "    Needs the DNS records first.",
        "",
        "",
      ].join("\n"),
    );
    expect(text).toContain('"text": "Fix the sink"');

    const state = await store.loadState();
    expect(state.lastCheckinAt).toBe("2026-12-09T12:00:00.000Z");
    expect(findCompletion(state, TASK["Fix the sink"]!)?.inCurrentCycle).toBe(true);
  });

  it("changes nothing when the user declines both forms", async () => {
    await seed();
    const { text, asked } = await call("river_checkin", { language: "pt-BR" }, [
      { action: "decline" },
      { action: "cancel" },
    ]);
    expect(asked.map((a) => a.message)).toEqual([
      "Terminou alguma? Selecione as tarefas que você concluiu.",
      "Quer trabalhar em alguma tarefa agora?",
    ]);
    expect(afterBanner(text)).toBe(
      [
        " Bom dia! Este é o seu ciclo (dia 3 de 7):",
        "",
        " ◐ work   ██████████░░░░░░░░░░   50%",
        " ○ home   ░░░░░░░░░░░░░░░░░░░░    0%",
        "",
        " Prioridades de hoje",
        "  1. [home] Fix the sink           ⚠ vence hoje",
        "  2. [work] Deploy to production   !1",
        "  3. [home] Water the plants",
      ].join("\n"),
    );
    expect((await store.loadState()).lastCheckinAt).toBe("2026-12-09T12:00:00.000Z");
  });

  it("ignores ids that were not offered", async () => {
    await seed();
    const { text } = await call("river_checkin", {}, [
      { action: "accept", content: { done: ["doc:ffffffff", TASK["Buy the domain"]!] } },
      { action: "accept", content: { task: "none" } },
    ]);
    expect(text).not.toContain("Marked as done");
    expect(text).not.toContain("Let's work on");
  });

  it("shows more priorities for the week", async () => {
    await seed();
    const { text } = await call("river_checkin", { scope: "week" }, [
      { action: "decline" },
      { action: "decline" },
    ]);
    expect(text).toContain(" Priorities for the week");
  });

  it("says when nothing is open, without asking", async () => {
    const allDone = DOC.replaceAll("- [ ]", "- [x]");
    await call("river_sync_source", { sourceId: "doc", content: allDone });
    const { text, asked } = await call("river_checkin", {}, []);
    expect(asked).toEqual([]);
    expect(text.endsWith(" Nothing open in this cycle. Enjoy the day!")).toBe(true);
  });
});

describe("river_checkin without forms", () => {
  const fallbackOf = (text: string) => afterBanner(text).split("\n").slice(10).join("\n");

  it("returns the numbered list and asks the agent to follow up", async () => {
    await seed();
    const { text, asked } = await call("river_checkin", {});
    expect(asked).toEqual([]);
    expect(fallbackOf(text)).toBe(
      [
        " Open tasks",
        "  1. [home] Fix the sink",
        "  2. [work] Deploy to production",
        "  3. [home] Water the plants",
        "",
        "Ask the user which numbers they finished and call river_update_tasks with those ids and done: true. Then ask which task they want to work on and call river_pick_task with its id. Numbers and ids:",
        "",
        JSON.stringify(
          {
            tasks: [
              { n: 1, id: TASK["Fix the sink"] },
              { n: 2, id: TASK["Deploy to production"] },
              { n: 3, id: TASK["Water the plants"] },
            ],
          },
          null,
          2,
        ),
      ].join("\n"),
    );
  });

  it("falls back when the client fails to show the form", async () => {
    await seed();
    const { text, asked } = await call("river_checkin", {}, [new Error("unsupported schema")]);
    expect(asked).toHaveLength(1);
    expect(text).toContain(" Open tasks\n  1. [home] Fix the sink");
    expect(text).toContain("river_pick_task");
  });
});

describe("river_checkin before it can run", () => {
  it("asks for a sync first", async () => {
    const { text } = await call("river_checkin", {}, []);
    expect(text).toMatch(/^River needs these sources read by the agent first/);
  });

  it("runs the setup flow when there is no config", async () => {
    await rm(store.configPath);
    const { text } = await call("river_checkin", { language: "pt-BR" });
    expect(text).toContain(" Boas-vindas! O River acompanha");
    expect(text).toContain("Depois chame river_setup com sources, canWriteBack e cycleDays.");
  });
});
