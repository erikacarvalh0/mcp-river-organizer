import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "../../src/server.js";
import { type Clock, fixedClock } from "../../src/services/index.js";
import { type Config, Store } from "../../src/store/index.js";

const FIXTURE = new URL("../fixtures/lists/reference.md", import.meta.url);
// 09:00 in São Paulo, day 3 of the cycle that started on Monday 2026-12-07.
const MORNING = fixedClock("2026-12-09T12:00:00Z", "America/Sao_Paulo");

let http: Server;
let base: string;
let served = { type: "text/markdown", body: "- [ ] Water the plants\n- [x] Call the plumber\n" };

beforeAll(async () => {
  http = createHttpServer((_, res) =>
    res.writeHead(200, { "content-type": served.type }).end(served.body),
  );
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => http.close(() => resolve()));
});

let home: string;
let store: Store;
let client: Client;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "river-status-"));
  store = new Store(home);
  await copyFile(FIXTURE, join(home, "tasks.md"));
  served = { type: "text/markdown", body: "- [ ] Water the plants\n- [x] Call the plumber\n" };
});

afterEach(async () => {
  await client?.close();
  await rm(home, { recursive: true, force: true });
});

const config = (sources: Config["sources"], language: Config["language"] = "auto"): Config => ({
  version: 1,
  language,
  cycle: { lengthDays: 7, startedAt: "2026-12-07" },
  sources,
});
const fileSource = (path = join(home, "tasks.md"), id = "notes"): Config["sources"][number] => ({
  id,
  type: "list",
  origin: { kind: "file", path },
});

async function status(language?: string, clock: Clock = MORNING) {
  const server = createServer({ home, clock, fetch: { timeoutMs: 500 } });
  client = new Client({ name: "test", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  const result = await client.callTool({
    name: "river_status",
    arguments: language ? { language } : {},
  });
  await client.close();
  return {
    text: (result.content as { text: string }[])[0]!.text,
    isError: result.isError === true,
  };
}

const BANNER_LINES = 5;
const body = (text: string) => text.split("\n").slice(BANNER_LINES).join("\n");

async function syncSource(
  sourceId: string,
  content: string | undefined,
  clock: Clock = MORNING,
  version?: string,
) {
  const server = createServer({ home, clock });
  const c = new Client({ name: "test", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), c.connect(a)]);
  await c.callTool({ name: "river_sync_source", arguments: { sourceId, content, version } });
  await c.close();
}

describe("river_status", () => {
  it("renders the reference fixture end to end", async () => {
    await store.saveConfig(config([fileSource()]));
    const { text, isError } = await status("pt-BR");
    expect(isError).toBe(false);
    expect(text).toBe(
      [
        "   / \\__          _",
        "  (    @\\___ _ __(_)_   _____ _ __",
        "  /         O '__| \\ \\ / / _ \\ '__|",
        " /   (_____/| |  | |\\ V /  __/ |",
        "/_____/   U |_|  |_| \\_/ \\___|_|",
        "",
        " Bom dia! Este é o seu ciclo (dia 3 de 7):",
        "",
        " ◐ side-project   ███░░░░░░░░░░░░░░░░░   17%",
        " ◐ travel         ███████░░░░░░░░░░░░░   33%",
        " ○ career         ░░░░░░░░░░░░░░░░░░░░    0%",
        "",
        " Prioridades de hoje",
        "  1. [side-project] Deploy to production      até 20/12 · !1",
        "  2. [side-project] Review it with a friend   !1",
        "  3. [career] Update the portfolio README     !1",
        "  4. [travel] Book the train                  até 05/01 · !2",
        "  5. [career] Send two applications",
      ].join("\n"),
    );
  });

  it("uses the config's language and the time of day", async () => {
    await store.saveConfig(config([fileSource()], "en"));
    const evening = fixedClock("2026-12-09T22:00:00Z", "America/Sao_Paulo");
    const { text } = await status(undefined, evening);
    expect(body(text)).toMatch(/^\n Good evening! Here's your cycle \(day 3 of 7\):/);
    expect(text).toContain(" Nothing finished today yet.");
    expect(text).toContain(" Tomorrow's priorities");
  });

  it("saves the rolled cycle and the completions it found", async () => {
    await store.saveConfig(config([fileSource()]));
    await status();
    const state = await store.loadState();
    expect(state.cycles.map((c) => c.startedAt)).toEqual(["2026-12-07"]);
    expect(Object.values(state.cycles[0]!.completions)).toEqual([
      "2026-12-09T12:00:00.000Z",
      "2026-12-09T12:00:00.000Z",
    ]);
  });

  it("leaves out tasks finished in an earlier cycle", async () => {
    await store.saveConfig(config([fileSource()]));
    await status();
    const nextWeek = fixedClock("2026-12-16T12:00:00Z", "America/Sao_Paulo");
    const { text } = await status("en", nextWeek);
    expect(text).toContain("(day 3 of 7)");
    expect(text).toContain(" ○ side-project   ░░░░░░░░░░░░░░░░░░░░    0%");
    expect(text).toContain(" ○ travel         ░░░░░░░░░░░░░░░░░░░░    0%");
  });

  it("fetches a plain-text url source and keeps its snapshot", async () => {
    const url = {
      id: "web",
      type: "list",
      origin: { kind: "url", url: `${base}/list.md` },
      writeBack: "local",
    } as const;
    await store.saveConfig(config([url]));
    const { text } = await status("en");
    expect(text).toContain(" ◐ Inbox   ██████████░░░░░░░░░░   50%");
    expect(text).toContain("  1. [Inbox] Water the plants");
    expect((await store.loadState()).snapshots.web?.via).toBe("fetch");
    expect(await store.loadSnapshot("web")).toBe(served.body);
  });

  it("asks the agent to sync an HTML source, then uses the synced copy", async () => {
    served = { type: "text/html", body: "<html>a doc</html>" };
    const url = {
      id: "doc",
      type: "list",
      origin: { kind: "url", url: `${base}/doc` },
      writeBack: "agent",
    } as const;
    await store.saveConfig(config([url, fileSource()]));

    const first = await status("en");
    expect(first.isError).toBe(false);
    expect(first.text).toMatch(/^River needs these sources read by the agent first/);
    const json = JSON.parse(first.text.slice(first.text.indexOf("{"))) as {
      needsSync: { sourceId: string; reason: string; instructions: string }[];
    };
    expect(json.needsSync).toHaveLength(1);
    expect(json.needsSync[0]).toMatchObject({ sourceId: "doc", reason: "not_text" });
    expect(json.needsSync[0]!.instructions).toContain("river_sync_source");

    await syncSource("doc", "# Doc\n\n## reading\n- [ ] Finish the novel !1\n");
    const second = await status("en");
    expect(second.text).toContain(" ○ reading        ░░░░░░░░░░░░░░░░░░░░    0%");
    expect(second.text).toContain("  1. [reading] Finish the novel");

    const later = fixedClock("2026-12-09T12:11:00Z", "America/Sao_Paulo");
    expect((await status("en", later)).text).toMatch(/^River needs these sources/);
  });

  it("gives the last version in needsSync, and a version-only sync makes it fresh", async () => {
    served = { type: "text/html", body: "<html>a doc</html>" };
    const url = {
      id: "doc",
      type: "list",
      origin: { kind: "url", url: `${base}/doc` },
      writeBack: "agent",
    } as const;
    await store.saveConfig(config([url]));
    await syncSource("doc", "# Doc\n\n## reading\n- [ ] Finish the novel\n", MORNING, "7");

    const later = fixedClock("2026-12-09T12:11:00Z", "America/Sao_Paulo");
    const stale = await status("en", later);
    const json = JSON.parse(stale.text.slice(stale.text.indexOf("{"))) as {
      needsSync: { lastVersion?: string; acceptsPatch?: boolean; instructions: string }[];
    };
    expect(json.needsSync[0]?.lastVersion).toBe("7");
    expect(json.needsSync[0]?.acceptsPatch).toBe(true);
    expect(json.needsSync[0]?.instructions).toContain("you may send `edits` instead of `content`");
    expect(json.needsSync[0]?.instructions).toContain("send `version` alone");

    await syncSource("doc", undefined, later, "7");
    expect((await status("en", later)).text).toContain("  1. [reading] Finish the novel");
  });

  it("shows the previous copy when a fetched source changed too much", async () => {
    const url = {
      id: "web",
      type: "list",
      origin: { kind: "url", url: `${base}/list.md` },
      writeBack: "local",
    } as const;
    await store.saveConfig(config([url]));
    await status("en");
    served = {
      type: "text/plain",
      body: Array.from({ length: 10 }, (_, i) => `- task ${i}`).join("\n"),
    };
    const later = fixedClock("2026-12-09T12:11:00Z", "America/Sao_Paulo");
    const { text } = await status("en", later);
    expect(text).toContain("  1. [Inbox] Water the plants");
    expect(text).toContain(
      "  ⚠ web: the new copy has 10 tasks, against 2. Showing the previous copy; sync with confirm: true if the change is right.",
    );
  });

  it("lists failing sources and still shows the others", async () => {
    await store.saveConfig(
      config([
        fileSource(),
        fileSource(join(home, "missing.md"), "gone"),
        { id: "pasted", type: "list", origin: { kind: "inline" } },
        fileSource(join(home, "empty.md"), "empty"),
      ]),
    );
    await writeFile(join(home, "empty.md"), "Just a paragraph.\n");
    const { text, isError } = await status("pt-BR");
    expect(isError).toBe(false);
    expect(text).toContain(" ◐ side-project");
    expect(text.split("\n").slice(-4)).toEqual([
      " Fontes com problemas:",
      "  ⚠ gone: arquivo não encontrado.",
      "  ⚠ pasted: a lista colada sumiu. Rode o river_setup de novo.",
      "  ⚠ empty: nenhuma lista de tarefas encontrada.",
    ]);
  });

  it("asks for setup when there is no config", async () => {
    expect(await status("pt-BR")).toEqual({
      text: "O River ainda não foi configurado. Rode o river_setup primeiro.",
      isError: true,
    });
  });
});
