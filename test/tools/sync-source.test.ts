import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "../../src/server.js";
import { fixedClock } from "../../src/services/index.js";
import { InlineMissingError, inlineOrigin } from "../../src/sources/index.js";
import { type Config, Store } from "../../src/store/index.js";

const CONFIG: Config = {
  version: 1,
  language: "en",
  cycle: { lengthDays: 7, startedAt: "2026-12-07" },
  sources: [
    {
      id: "pending",
      type: "list",
      origin: { kind: "url", url: "https://example.com/doc" },
      writeBack: "agent",
    },
    { id: "pasted", type: "list", origin: { kind: "inline" } },
    { id: "notes", type: "list", origin: { kind: "file", path: "~/notes.md" } },
  ],
};
const DOC =
  "# Tasks\n\n## travel\n- [ ] Book the train\n- [x] Renew the passport\n\n## career\n- [ ] Send two applications\n";

let home: string;
let store: Store;
let client: Client;

async function connect(clock = fixedClock("2026-12-09T09:00:00Z")) {
  const server = createServer({ home, clock });
  client = new Client({ name: "test", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
}

async function call(args: Record<string, unknown>) {
  const result = await client.callTool({ name: "river_sync_source", arguments: args });
  const content = result.content as { type: string; text: string }[];
  return { text: content[0]!.text, isError: result.isError === true };
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "river-sync-"));
  store = new Store(home);
});

afterEach(async () => {
  await client?.close();
  await rm(home, { recursive: true, force: true });
});

describe("river_sync_source", () => {
  it("is listed with its input schema", async () => {
    await connect();
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "river_sync_source");
    expect(Object.keys(tool!.inputSchema.properties ?? {})).toEqual([
      "sourceId",
      "content",
      "version",
      "confirm",
    ]);
  });

  it("stores the snapshot file and state, and summarizes", async () => {
    await store.saveConfig(CONFIG);
    await connect();
    const { text, isError } = await call({ sourceId: "pending", content: DOC });
    expect(isError).toBe(false);
    expect(text).toBe(
      [
        "Synced pending: 3 tasks (done: 1).",
        "  • travel: 2",
        "  • career: 1",
        "Done since the last sync (1):",
        "  ✓ Renew the passport",
      ].join("\n"),
    );
    expect(await store.loadSnapshot("pending")).toBe(DOC);
    expect((await stat(store.snapshotPath("pending"))).mode & 0o777).toBe(0o600);
    const state = await store.loadState();
    expect(state.snapshots.pending).toMatchObject({
      via: "agent",
      taskCount: 3,
      syncedAt: "2026-12-09T09:00:00.000Z",
    });
    expect(state.cycles).toHaveLength(1);
  });

  it("stores the source's version with the snapshot", async () => {
    await store.saveConfig(CONFIG);
    await connect();
    await call({ sourceId: "pending", content: DOC, version: "284" });
    expect((await store.loadState()).snapshots.pending?.version).toBe("284");
  });

  it("renews the snapshot when the version is unchanged, with no content", async () => {
    await store.saveConfig(CONFIG);
    await connect(fixedClock("2026-12-09T09:00:00Z"));
    await call({ sourceId: "pending", content: DOC, version: "284" });
    await client.close();

    await connect(fixedClock("2026-12-09T10:00:00Z"));
    expect(await call({ sourceId: "pending", version: "284" })).toEqual({
      text: "pending is unchanged: River keeps its copy.",
      isError: false,
    });
    const snapshot = (await store.loadState()).snapshots.pending;
    expect(snapshot).toMatchObject({ syncedAt: "2026-12-09T10:00:00.000Z", version: "284" });
    expect(await store.loadSnapshot("pending")).toBe(DOC);
  });

  it.each([
    ["a different version", { version: "285" }],
    ["no version", {}],
  ])("asks for the content when the call has %s", async (_, args) => {
    await store.saveConfig(CONFIG);
    await connect();
    await call({ sourceId: "pending", content: DOC, version: "284" });
    const before = (await store.loadState()).snapshots.pending;
    const { text, isError } = await call({ sourceId: "pending", ...args });
    expect(isError).toBe(true);
    expect(text).toBe(
      "River has no copy of pending at that version: send the full content, with the version.",
    );
    expect((await store.loadState()).snapshots.pending).toEqual(before);
  });

  it("asks for the content when the snapshot was stored without a version", async () => {
    await store.saveConfig(CONFIG);
    await connect();
    await call({ sourceId: "pending", content: DOC });
    expect((await call({ sourceId: "pending", version: "284" })).isError).toBe(true);
  });

  it("stores inline lists, which the inline origin reads back", async () => {
    await store.saveConfig(CONFIG);
    await connect();
    await call({ sourceId: "pasted", content: "- water the plants\n- call the plumber" });
    expect((await store.loadState()).snapshots.pasted?.via).toBe("inline");
    expect(await inlineOrigin(store, "pasted").read()).toEqual({
      content: "- water the plants\n- call the plumber",
      via: "inline",
    });
    await expect(inlineOrigin(store, "other").read()).rejects.toThrow(InlineMissingError);
  });

  it("keeps the old snapshot on drift and explains, in the config's language", async () => {
    await store.saveConfig({ ...CONFIG, language: "pt-BR" });
    await connect();
    await call({ sourceId: "pending", content: DOC });
    const { text, isError } = await call({ sourceId: "pending", content: "- [ ] only one" });
    expect(isError).toBe(true);
    expect(text).toMatch(/^Não sincronizada: pending agora tem 1 tarefa, contra 3/);
    expect(text).toContain("confirm: true");
    expect(await store.loadSnapshot("pending")).toBe(DOC);

    const confirmed = await call({ sourceId: "pending", content: "- [ ] only one", confirm: true });
    expect(confirmed.text).toBe("pending sincronizada: 1 tarefa (feitas: 0).\n  • Inbox: 1");
  });

  it("lists parse warnings", async () => {
    await store.saveConfig(CONFIG);
    await connect();
    const { text } = await call({
      sourceId: "pending",
      content: "- [ ] Pay due:2026-02-30\n- [ ]",
    });
    expect(text).toContain("Warnings:");
    expect(text).toContain(
      '  ⚠ line 1: "due:2026-02-30" is not a valid date, so it was kept in the text',
    );
    expect(text).toContain("  ⚠ line 2: a list item with no text was skipped");
  });

  it.each([
    [{ sourceId: "pending", content: "No list here." }, /found no list/],
    [{ sourceId: "missing", content: DOC }, /There is no source "missing"/],
    [{ sourceId: "notes", content: DOC }, /is a file/],
  ])("refuses %j", async (args, message) => {
    await store.saveConfig(CONFIG);
    await connect();
    const { text, isError } = await call(args);
    expect(isError).toBe(true);
    expect(text).toMatch(message);
    expect(await store.loadSnapshot("pending")).toBeNull();
  });

  it("asks for setup when there is no config", async () => {
    await connect();
    expect(await call({ sourceId: "pending", content: DOC })).toEqual({
      text: "River isn't set up yet. Run river_setup first.",
      isError: true,
    });
  });

  it("reports a corrupt state file without touching it", async () => {
    await store.saveConfig(CONFIG);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(store.statePath, "{ not json");
    await connect();
    const { text, isError } = await call({ sourceId: "pending", content: DOC });
    expect(isError).toBe(true);
    expect(text).toContain("is not valid JSON");
    expect(await readFile(store.statePath, "utf8")).toBe("{ not json");
  });
});
