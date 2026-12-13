import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  type ElicitRequest,
  ElicitRequestSchema,
  type ElicitResult,
} from "@modelcontextprotocol/sdk/types.js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "../../src/server.js";
import { type Clock, fixedClock } from "../../src/services/index.js";
import { Store } from "../../src/store/index.js";

const CLOCK = fixedClock("2026-12-09T12:00:00Z", "America/Sao_Paulo");
const FIXTURE = new URL("../fixtures/lists/reference.md", import.meta.url);

let http: Server;
let base: string;

beforeAll(async () => {
  http = createHttpServer((req, res) => {
    if (req.url === "/list.md") {
      res.writeHead(200, { "content-type": "text/markdown" }).end("- [ ] Water the plants\n");
    } else {
      res.writeHead(200, { "content-type": "text/html" }).end("<html>doc</html>");
    }
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => http.close(() => resolve()));
});

let home: string;
let store: Store;
let tasksFile: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "river-setup-tool-"));
  store = new Store(home);
  tasksFile = join(home, "tasks.md");
  await copyFile(FIXTURE, tasksFile);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function call(
  name: string,
  args: Record<string, unknown>,
  answers?: ElicitResult[],
  clock: Clock = CLOCK,
) {
  const server = createServer({ home, clock, fetch: { timeoutMs: 500 } });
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
  return {
    text: (result.content as { text: string }[])[0]!.text,
    isError: result.isError === true,
    asked,
  };
}

const BANNER_END = "/_____/   U |_|  |_| \\_/ \\___|_|\n\n";
const afterBanner = (text: string) => text.slice(text.indexOf(BANNER_END) + BANNER_END.length);

describe("river_setup with a form", () => {
  it("asks, validates every source, saves and summarizes", async () => {
    const { text, isError, asked } = await call("river_setup", {}, [
      {
        action: "accept",
        content: {
          sources: `${tasksFile}\n${base}/list.md`,
          cycle: "15",
          canWriteBack: true,
        },
      },
    ]);
    expect(isError).toBe(false);
    expect(asked).toHaveLength(1);
    expect(
      Object.keys(
        (asked[0] as { requestedSchema: { properties: object } }).requestedSchema.properties,
      ),
    ).toEqual(["sources", "cycle", "customDays", "canWriteBack"]);

    expect(afterBanner(text)).toBe(
      [
        " Welcome! River keeps your tasks and priorities in view, one cycle at a time.",
        "",
        " Sources",
        "  ✓ tasks: 11 tasks",
        "    side-project 6 · travel 3 · career 2",
        '    ⚠ line 25: "(até 31/02)" is not a valid date, so it was kept in the text',
        "  ✓ 127-0-0-1: 1 task",
        "    Inbox 1",
        "",
        " Cycle: 15 days, from 12/09 to 12/23.",
        "",
        ' All set! Say "good morning" or run /river whenever you want a check-in.',
      ].join("\n"),
    );

    expect(await store.loadConfig()).toEqual({
      version: 1,
      language: "auto",
      cycle: { lengthDays: 15, startedAt: "2026-12-09" },
      sources: [
        { id: "tasks", type: "list", origin: { kind: "file", path: tasksFile } },
        {
          id: "127-0-0-1",
          type: "list",
          origin: { kind: "url", url: `${base}/list.md` },
          writeBack: "agent",
        },
      ],
    });
    expect(await store.loadSnapshot("127-0-0-1")).toBe("- [ ] Water the plants\n");
    expect((await store.loadState()).cycles).toHaveLength(1);
  });

  it("takes a custom cycle length", async () => {
    await call("river_setup", {}, [
      { action: "accept", content: { sources: tasksFile, cycle: "custom", customDays: 10 } },
    ]);
    expect((await store.loadConfig())!.cycle.lengthDays).toBe(10);
  });

  it("asks for the number of days when custom has none", async () => {
    const { text, isError } = await call("river_setup", { language: "pt-BR" }, [
      { action: "accept", content: { sources: tasksFile, cycle: "custom" } },
    ]);
    expect(isError).toBe(true);
    expect(text).toBe("Para um ciclo personalizado, informe um número de dias de 1 a 365.");
    expect(await store.loadConfig()).toBeNull();
  });

  it("saves nothing when the user cancels", async () => {
    const { text } = await call("river_setup", {}, [{ action: "cancel" }]);
    expect(text).toBe("Setup cancelled. Nothing was saved.");
    expect(await store.loadConfig()).toBeNull();
  });
});

describe("river_setup with answers from the agent", () => {
  it("stores a pasted list, in the user's language", async () => {
    const { text } = await call("river_setup", {
      language: "pt-BR",
      sources: "Minha semana\n- [ ] ligar pra mãe\n- [x] pagar o aluguel",
      cycleDays: 7,
    });
    expect(afterBanner(text)).toContain("  ✓ pasted: 2 tarefas\n    Inbox 2");
    expect(text).toContain(" Ciclo: 7 dias, de 09/12 a 15/12.");
    const config = await store.loadConfig();
    expect(config!.language).toBe("pt-BR");
    expect(config!.sources).toEqual([{ id: "pasted", type: "list", origin: { kind: "inline" } }]);
    expect(await store.loadSnapshot("pasted")).toBe(
      "Minha semana\n- [ ] ligar pra mãe\n- [x] pagar o aluguel\n",
    );

    const status = await call("river_status", {});
    expect(status.text).toContain(" ◐ Inbox   ██████████░░░░░░░░░░   50%");
  });

  it("saves a link it can't read and asks the agent to sync it", async () => {
    const { text } = await call("river_setup", {
      sources: `${base}/doc`,
      canWriteBack: true,
    });
    expect(text).toContain("  … 127-0-0-1: River will read it through the agent (below)");
    expect(text).toContain('"reason": "not_text"');
    expect((await store.loadConfig())!.sources[0]).toMatchObject({ writeBack: "agent" });

    const synced = await call("river_sync_source", {
      sourceId: "127-0-0-1",
      content: "# Doc\n\n## work\n- [ ] Deploy\n",
    });
    expect(synced.isError).toBe(false);
  });

  it("asks the agent to collect the answers when there are no forms", async () => {
    const { text, isError } = await call("river_setup", {});
    expect(isError).toBe(false);
    expect(afterBanner(text)).toMatch(/^ Welcome!.*\n\nAsk the user: 1\) where their tasks are/);
    expect(await store.loadConfig()).toBeNull();
  });
});

describe("river_setup refuses bad sources", () => {
  it("lists every source it can't use and saves nothing", async () => {
    const { text, isError } = await call("river_setup", {
      sources: `${join(home, "missing.md")}\n${home}\n${tasksFile}`,
    });
    expect(isError).toBe(true);
    expect(text).toBe(
      [
        "River can't use these sources, so nothing was saved:",
        `  ⚠ "${join(home, "missing.md")}": file not found`,
        `  ⚠ "${home}": this is not a file`,
      ].join("\n"),
    );
    expect(await store.loadConfig()).toBeNull();
  });

  it("refuses a file with no list", async () => {
    await writeFile(join(home, "prose.md"), "Just a paragraph.\n");
    const { text, isError } = await call("river_setup", { sources: join(home, "prose.md") });
    expect(isError).toBe(true);
    expect(text).toContain('  ⚠ "prose": no list of tasks found');
  });

  it("refuses an empty answer", async () => {
    const { text, isError } = await call("river_setup", { sources: "  " });
    expect(isError).toBe(true);
    expect(text).toBe("No task source was given. Add at least one link, file path or list.");
  });
});

describe("river_setup again", () => {
  it("replaces the sources but keeps the cycle history", async () => {
    await call("river_setup", { sources: tasksFile });
    await call("river_status", {});
    const later = fixedClock("2026-12-20T12:00:00Z", "America/Sao_Paulo");
    await call("river_setup", { sources: "- [ ] a new list", cycleDays: 30 }, undefined, later);

    const config = await store.loadConfig();
    expect(config!.cycle).toEqual({ lengthDays: 30, startedAt: "2026-12-09" });
    expect(config!.sources.map((s) => s.id)).toEqual(["pasted"]);
    const cycles = (await store.loadState()).cycles.map((c) => `${c.startedAt}..${c.endsAt}`);
    expect(cycles).toEqual(["2026-12-09..2026-12-16", "2026-12-16..2027-01-15"]);
  });
});
