import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
import { type Clock, completedOn, fixedClock } from "../../src/services/index.js";
import { parseList } from "../../src/sources/index.js";
import { type Config, Store } from "../../src/store/index.js";

const ZONE = "America/Sao_Paulo";
// Wednesday 2026-12-09 in São Paulo (UTC-3).
const MORNING = fixedClock("2026-12-09T12:00:00Z", ZONE); // 09:00
const AFTERNOON = fixedClock("2026-12-09T18:00:00Z", ZONE); // 15:00
const EVENING = fixedClock("2026-12-09T23:30:00Z", ZONE); // 20:30
const NEXT_MORNING = fixedClock("2026-12-10T11:00:00Z", ZONE); // 08:00

const DOC = [
  "# Doc",
  "",
  "## website",
  "- [ ] Fix the contact form validation",
  "- [ ] Update the sitemap",
  "- [ ] Deploy to production !1",
  "",
  "## travel",
  "- [ ] Book hotel in Lisbon (até 10/12)",
  "- [ ] Renew the passport",
  "",
].join("\n");
const TASK: Record<string, string> = Object.fromEntries(
  parseList(DOC, "doc", "2026-12-07").tasks.map((t) => [t.text, t.id]),
);

let home: string;
let store: Store;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "river-evening-"));
  store = new Store(home);
  const config: Config = {
    version: 1,
    language: "en",
    cycle: { lengthDays: 7, startedAt: "2026-12-07" },
    sources: [{ id: "doc", type: "list", origin: { kind: "inline" } }],
  };
  await store.saveConfig(config);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function call(
  name: string,
  args: Record<string, unknown>,
  clock: Clock,
  answers?: ElicitResult[],
) {
  const server = createServer({ home, clock });
  const client = new Client(
    { name: "test", version: "0.0.0" },
    answers ? { capabilities: { elicitation: { form: {} } } } : {},
  );
  const asked: ElicitRequest["params"][] = [];
  if (answers) {
    client.setRequestHandler(ElicitRequestSchema, async (request) => {
      asked.push(request.params);
      return answers.shift() ?? { action: "cancel" };
    });
  }
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  return { text: (result.content as { text: string }[])[0]!.text, asked };
}

const BANNER_END = "/_____/   U |_|  |_| \\_/ \\___|_|\n\n";
const afterBanner = (text: string) => text.slice(text.indexOf(BANNER_END) + BANNER_END.length);

/** A day: synced in the morning, three tasks done during the day. */
async function busyDay() {
  await call("river_sync_source", { sourceId: "doc", content: DOC }, MORNING);
  await call(
    "river_update_tasks",
    { taskIds: [TASK["Fix the contact form validation"], TASK["Update the sitemap"]], done: true },
    MORNING,
  );
  await call(
    "river_update_tasks",
    { taskIds: [TASK["Book hotel in Lisbon"]], done: true },
    AFTERNOON,
  );
}

const decline = (): ElicitResult[] => [{ action: "decline" }, { action: "decline" }];

describe("check-in by time of day", () => {
  it.each([
    ["morning", MORNING],
    ["afternoon", AFTERNOON],
    ["evening", EVENING],
  ])("renders the %s check-in", async (_, clock) => {
    await busyDay();
    const { text } = await call("river_checkin", {}, clock, decline());
    expect(afterBanner(text)).toMatchSnapshot();
  });

  it("recaps the day and shows tomorrow's top 3 in the evening", async () => {
    await busyDay();
    const { text } = await call("river_checkin", {}, EVENING, decline());
    expect(afterBanner(text)).toBe(
      [
        " Good evening! Here's your cycle (day 3 of 7):",
        "",
        " ◐ website   █████████████░░░░░░░   67%",
        " ◐ travel    ██████████░░░░░░░░░░   50%",
        "",
        " Today you finished 3 tasks:",
        "  website   ✓ Fix the contact form validation",
        "            ✓ Update the sitemap",
        "  travel    ✓ Book hotel in Lisbon",
        "",
        " Tomorrow's priorities",
        "  1. [website] Deploy to production   !1",
        "  2. [travel] Renew the passport",
      ].join("\n"),
    );
  });

  it("asks the evening questions and plans tomorrow's first task", async () => {
    await busyDay();
    const { text, asked } = await call("river_checkin", { language: "pt-BR" }, EVENING, [
      { action: "accept", content: { done: [TASK["Renew the passport"]!] } },
      { action: "accept", content: { task: TASK["Deploy to production"]! } },
    ]);
    expect(asked.map((a) => a.message)).toEqual([
      "Mais alguma concluída hoje? Selecione as tarefas que você terminou.",
      "Quer escolher a primeira tarefa de amanhã?",
    ]);
    expect(text).toContain(" Hoje você concluiu 4 tarefas:");
    expect(text).toContain(" Amanhã você começa por: [website] Deploy to production");
    expect(text).not.toContain("Bora trabalhar em");
    expect((await store.loadState()).plannedTask).toEqual({
      taskId: TASK["Deploy to production"],
      date: "2026-12-10",
    });

    const morning = await call("river_status", { language: "pt-BR" }, NEXT_MORNING);
    expect(afterBanner(morning.text).split("\n").slice(0, 3)).toEqual([
      " Bom dia! Este é o seu ciclo (dia 4 de 7):",
      "",
      " Hoje você planejou começar por: [website] Deploy to production",
    ]);
  });

  it("drops the plan once the task is done or the day has passed", async () => {
    await busyDay();
    await call("river_checkin", {}, EVENING, [
      { action: "decline" },
      { action: "accept", content: { task: TASK["Deploy to production"]! } },
    ]);
    const dayAfter = fixedClock("2026-12-11T12:00:00Z", ZONE);
    expect((await call("river_status", {}, dayAfter)).text).not.toContain("planned");

    await call(
      "river_update_tasks",
      { taskIds: [TASK["Deploy to production"]], done: true },
      NEXT_MORNING,
    );
    expect((await call("river_status", {}, NEXT_MORNING)).text).not.toContain("planned");
  });

  it("says so when nothing was finished today", async () => {
    await call("river_sync_source", { sourceId: "doc", content: DOC }, MORNING);
    const { text } = await call("river_status", {}, EVENING);
    expect(text).toContain(" Nothing finished today yet.");
  });
});

describe("recap and tasks done before River saw them", () => {
  it("leaves out what was already done at the first read, and keeps it in progress", async () => {
    await call(
      "river_sync_source",
      { sourceId: "doc", content: DOC.replace("- [ ] Update", "- [x] Update") },
      MORNING,
    );
    const { text } = await call("river_status", {}, EVENING);
    expect(text).toContain(" ◐ website   ███████░░░░░░░░░░░░░   33%");
    expect(text).toContain(" Nothing finished today yet.");
  });

  it("recaps a task checked in a file after River first read it", async () => {
    const path = join(home, "notes.md");
    await writeFile(path, "- [x] Old task\n- [ ] Water the plants\n");
    await store.saveConfig({
      ...(await store.loadConfig())!,
      sources: [{ id: "notes", type: "list", origin: { kind: "file", path } }],
    });
    await call("river_status", {}, MORNING);
    await writeFile(path, "- [x] Old task\n- [x] Water the plants\n");
    const { text } = await call("river_status", {}, EVENING);
    expect(text).toContain(" Today you finished 1 task:\n  Inbox   ✓ Water the plants");
  });
});

describe("completedOn", () => {
  it("uses the local date of each completion", () => {
    const tasks = parseList("- [x] late\n- [x] early\n", "s", "2026-12-07").tasks;
    const state = {
      version: 1 as const,
      cycles: [
        {
          startedAt: "2026-12-07",
          endsAt: "2026-12-14",
          completions: {
            // 23:30 on the 9th in São Paulo, already the 10th in UTC.
            [tasks[0]!.id]: "2026-12-10T02:30:00.000Z",
            [tasks[1]!.id]: "2026-12-10T10:00:00.000Z",
          },
        },
      ],
      snapshots: {},
      localDone: {},
    };
    expect(completedOn(tasks, state, "2026-12-09", ZONE).map((t) => t.text)).toEqual(["late"]);
    expect(completedOn(tasks, state, "2026-12-10", "UTC").map((t) => t.text)).toEqual([
      "late",
      "early",
    ]);
  });
});
