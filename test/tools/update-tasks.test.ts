import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "../../src/server.js";
import { findCompletion, fixedClock } from "../../src/services/index.js";
import { parseList } from "../../src/sources/index.js";
import { type Config, Store } from "../../src/store/index.js";

const CLOCK = fixedClock("2026-12-09T12:00:00Z", "America/Sao_Paulo");
const NOW = "2026-12-09T12:00:00.000Z";
// Nothing listens on port 1: a url source there always needs a sync.
const OFFLINE = "http://127.0.0.1:1/doc";
const DOC =
  "# Doc\n\n## work\n### Launch\n- [ ] Deploy to production\n- [x] Buy the domain\n\n## home\n- [ ] Fix the sink\n- [ ] Fix the sink\n";

const CONFIG: Config = {
  version: 1,
  language: "en",
  cycle: { lengthDays: 7, startedAt: "2026-12-07" },
  sources: [
    { id: "doc", type: "list", origin: { kind: "url", url: OFFLINE }, writeBack: "agent" },
    {
      id: "mine",
      type: "list",
      origin: { kind: "url", url: "http://127.0.0.1:1/mine" },
      writeBack: "local",
    },
    { id: "pasted", type: "list", origin: { kind: "inline" } },
    { id: "notes", type: "list", origin: { kind: "file", path: "" } },
  ],
};

let home: string;
let store: Store;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "river-update-"));
  store = new Store(home);
  CONFIG.sources[3] = {
    id: "notes",
    type: "list",
    origin: { kind: "file", path: join(home, "notes.md") },
  };
  await store.saveConfig(CONFIG);
  const { writeFile } = await import("node:fs/promises");
  await writeFile(join(home, "notes.md"), "- [ ] Read a book\n");
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown>) {
  const server = createServer({ home, clock: CLOCK, fetch: { timeoutMs: 500 } });
  const client = new Client({ name: "test", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  return {
    text: (result.content as { text: string }[])[0]!.text,
    isError: result.isError === true,
  };
}

const ids = (sourceId: string, content: string) =>
  Object.fromEntries(
    parseList(content, sourceId, "2026-12-07").tasks.map((t, i) => [`${t.text}#${i}`, t.id]),
  );

async function seed() {
  await call("river_sync_source", { sourceId: "doc", content: DOC });
  await call("river_sync_source", {
    sourceId: "mine",
    content: "- [ ] Water the plants\n- [x] Pay rent\n",
  });
  await call("river_sync_source", { sourceId: "pasted", content: "- call mom\n- buy bread\n" });
}

const writeBackOf = (text: string) =>
  JSON.parse(text.slice(text.indexOf('{\n  "writeBack"'))) as {
    writeBack: { sourceId: string; url: string; changes: unknown[] }[];
  };

describe("river_update_tasks: url with writeBack agent", () => {
  it("checks the box in River's copy and returns a writeBack block", async () => {
    await seed();
    const id = ids("doc", DOC)["Deploy to production#0"]!;
    const { text, isError } = await call("river_update_tasks", { taskIds: [id], done: true });
    expect(isError).toBe(false);
    expect(text.startsWith(" Marked as done (1):\n  ✓ [work] Deploy to production\n\n")).toBe(true);
    expect(text).toContain(" ✓ work    ████████████████████  100%");
    expect(text).toContain("writeBackFailed: true");
    expect(writeBackOf(text)).toEqual({
      writeBack: [
        {
          sourceId: "doc",
          url: OFFLINE,
          changes: [
            {
              path: ["work", "Launch"],
              text: "Deploy to production",
              done: true,
              line: "- [ ] Deploy to production",
            },
          ],
        },
      ],
    });
    expect(await store.loadSnapshot("doc")).toBe(DOC.replace("- [ ] Deploy", "- [x] Deploy"));
    const state = await store.loadState();
    expect(state.snapshots.doc!.doneIds).toContain(id);
    expect(findCompletion(state, id)).toEqual({ at: NOW, inCurrentCycle: true });

    const status = await call("river_status", {});
    expect(status.text).toContain(" ✓ work");
  });

  it("rolls everything back when the agent could not apply it", async () => {
    await seed();
    const id = ids("doc", DOC)["Deploy to production#0"]!;
    await call("river_update_tasks", { taskIds: [id], done: true });
    const { text } = await call("river_update_tasks", {
      taskIds: [id],
      done: true,
      writeBackFailed: true,
    });
    expect(text.startsWith(" Undone because the source wasn't updated (1):")).toBe(true);
    expect(text).not.toContain('"writeBack"');
    expect(await store.loadSnapshot("doc")).toBe(DOC);
    const state = await store.loadState();
    expect(state.snapshots.doc!.doneIds).not.toContain(id);
    expect(findCompletion(state, id)).toBeUndefined();
  });

  it("reopens a checked task through the source", async () => {
    await seed();
    const id = ids("doc", DOC)["Buy the domain#1"]!;
    const { text } = await call("river_update_tasks", { taskIds: [id], done: false });
    expect(text.startsWith(" Open again (1):\n  ○ [work] Buy the domain")).toBe(true);
    expect(writeBackOf(text).writeBack[0]!.changes).toEqual([
      {
        path: ["work", "Launch"],
        text: "Buy the domain",
        done: false,
        line: "- [x] Buy the domain",
      },
    ]);
  });

  it("groups several changes and handles identical tasks one by one", async () => {
    await seed();
    const all = ids("doc", DOC);
    const { text } = await call("river_update_tasks", {
      taskIds: [all["Fix the sink#2"]!, all["Fix the sink#3"]!, all["Deploy to production#0"]!],
      done: true,
    });
    expect(writeBackOf(text).writeBack[0]!.changes).toHaveLength(3);
    expect(await store.loadSnapshot("doc")).toBe(DOC.replaceAll("- [ ]", "- [x]"));
  });

  it("says when a task is already in that state", async () => {
    await seed();
    const id = ids("doc", DOC)["Buy the domain#1"]!;
    const { text, isError } = await call("river_update_tasks", { taskIds: [id], done: true });
    expect(isError).toBe(false);
    expect(text).toBe(" Already that way (1):\n  ○ [work] Buy the domain");
  });
});

describe("river_update_tasks: local marks", () => {
  it("keeps a local mark for writeBack local and undoes it", async () => {
    await seed();
    const id = ids("mine", "- [ ] Water the plants\n- [x] Pay rent\n")["Water the plants#0"]!;
    const done = await call("river_update_tasks", { taskIds: [id], done: true });
    expect(done.text).not.toContain('"writeBack"');
    expect((await store.loadState()).localDone[id]).toBe(NOW);

    await call("river_update_tasks", { taskIds: [id], done: false });
    const state = await store.loadState();
    expect(state.localDone[id]).toBeUndefined();
    expect(findCompletion(state, id)).toBeUndefined();
  });

  it("can't reopen a task checked in a local-only source", async () => {
    await seed();
    const id = ids("mine", "- [ ] Water the plants\n- [x] Pay rent\n")["Pay rent#1"]!;
    const { text, isError } = await call("river_update_tasks", { taskIds: [id], done: false });
    expect(isError).toBe(true);
    expect(text).toBe(
      " Not changed:\n  ⚠ [Inbox] Pay rent: it is checked in the source, so River can't reopen it",
    );
  });

  it("marks inline tasks locally", async () => {
    await seed();
    const id = ids("pasted", "- call mom\n- buy bread\n")["call mom#0"]!;
    await call("river_update_tasks", { taskIds: [id], done: true });
    expect((await store.loadState()).localDone[id]).toBe(NOW);
    expect(await store.loadSnapshot("pasted")).toBe("- call mom\n- buy bread\n");
  });

  it("marks plain bullets of an agent source locally, without writeBack", async () => {
    const plain = "- water the plants\n- call mom\n";
    await call("river_sync_source", { sourceId: "doc", content: plain });
    await call("river_sync_source", { sourceId: "mine", content: "- a\n" });
    await call("river_sync_source", { sourceId: "pasted", content: "- b\n" });
    const id = ids("doc", plain)["call mom#1"]!;
    const { text } = await call("river_update_tasks", { taskIds: [id], done: true });
    expect(text).not.toContain('"writeBack"');
    expect((await store.loadState()).localDone[id]).toBe(NOW);
    expect(await store.loadSnapshot("doc")).toBe(plain);
  });
});

describe("river_update_tasks: problems", () => {
  it("reports unknown ids and file sources, in Portuguese too", async () => {
    await seed();
    const fileId = ids("notes", "- [ ] Read a book\n")["Read a book#0"]!;
    const { text, isError } = await call("river_update_tasks", {
      taskIds: ["doc:00000000", fileId],
      done: true,
      language: "pt-BR",
    });
    expect(isError).toBe(true);
    expect(text).toBe(
      [
        " Não alteradas:",
        "  ⚠ doc:00000000: não existe tarefa com este id. Chame river_status para ver a lista atual.",
        "  ⚠ [Inbox] Read a book: marcar tarefas em arquivos chega numa versão futura",
      ].join("\n"),
    );
  });

  it("asks for a sync when a url source has no fresh copy", async () => {
    const { text } = await call("river_update_tasks", { taskIds: ["doc:x"], done: true });
    expect(text).toMatch(/^River needs these sources read by the agent first/);
  });
});
