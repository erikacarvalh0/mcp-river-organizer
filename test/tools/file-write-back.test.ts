import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "../../src/server.js";
import { findCompletion, fixedClock, rollCycles, updateTasks } from "../../src/services/index.js";
import { parseList } from "../../src/sources/index.js";
import { type Config, emptyState, Store } from "../../src/store/index.js";

const CLOCK = fixedClock("2026-12-09T12:00:00Z", "America/Sao_Paulo");
const NOW = "2026-12-09T12:00:00.000Z";
const START = "2026-12-07";
const NOTES =
  "# Notes\r\n\r\n## work\r\n- [ ] Deploy to production !1\r\n  keep this note\r\n* [X] Buy the domain\r\n- [ ] Tidy the desk\r\n\r\n## home\r\n1. [ ] Fix the sink (até 20/12)\r\n";

let home: string;
let store: Store;
let path: string;

const config = (): Config => ({
  version: 1,
  language: "en",
  cycle: { lengthDays: 7, startedAt: START },
  sources: [{ id: "notes", type: "list", origin: { kind: "file", path } }],
});
const id = (text: string, content = NOTES) =>
  parseList(content, "notes", START).tasks.find((t) => t.text === text)!.id;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "river-file-"));
  store = new Store(home);
  path = join(home, "notes.md");
  await writeFile(path, NOTES);
  await store.saveConfig(config());
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function update(args: Record<string, unknown>) {
  const server = createServer({ home, clock: CLOCK });
  const client = new Client({ name: "test", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  const result = await client.callTool({ name: "river_update_tasks", arguments: args });
  await client.close();
  return {
    text: (result.content as { text: string }[])[0]!.text,
    isError: result.isError === true,
  };
}

describe("file write-back", () => {
  it("checks only the task's box and keeps every other byte", async () => {
    await chmod(path, 0o640);
    const { text, isError } = await update({ taskIds: [id("Deploy to production")], done: true });
    expect(isError).toBe(false);
    expect(text.startsWith(" Marked as done (1):\n  ✓ [work] Deploy to production")).toBe(true);
    expect(text).not.toContain('"writeBack"');
    expect(await readFile(path, "utf8")).toBe(
      NOTES.replace("- [ ] Deploy to production", "- [x] Deploy to production"),
    );
    expect((await stat(path)).mode & 0o777).toBe(0o640);
    const state = await store.loadState();
    expect(findCompletion(state, id("Deploy to production"))).toEqual({
      at: NOW,
      inCurrentCycle: true,
    });
  });

  it("unchecks a done task in the file", async () => {
    await update({ taskIds: [id("Buy the domain")], done: false });
    expect(await readFile(path, "utf8")).toBe(NOTES.replace("* [X] Buy", "* [ ] Buy"));
  });

  it("changes several tasks of one file in one call", async () => {
    await update({
      taskIds: [id("Deploy to production"), id("Tidy the desk"), id("Fix the sink")],
      done: true,
    });
    expect(await readFile(path, "utf8")).toBe(NOTES.replaceAll("[ ]", "[x]"));
  });

  it("keeps a local mark for a plain bullet and leaves the file alone", async () => {
    const plain = "- water the plants\n- call mom\n";
    await writeFile(path, plain);
    const taskId = id("call mom", plain);
    await update({ taskIds: [taskId], done: true });
    expect(await readFile(path, "utf8")).toBe(plain);
    expect((await store.loadState()).localDone[taskId]).toBe(NOW);
  });

  it("refuses to edit a file that isn't UTF-8", async () => {
    const latin1 = Buffer.concat([
      Buffer.from("- [ ] caf"),
      Buffer.from([0xe9]),
      Buffer.from("\n"),
    ]);
    await writeFile(path, latin1);
    const tasks = parseList(latin1.toString("utf8"), "notes", START).tasks;
    const { text, isError } = await update({ taskIds: [tasks[0]!.id], done: true });
    expect(isError).toBe(true);
    expect(text).toContain("River only edits UTF-8 files, so it left this one alone");
    expect(await readFile(path)).toEqual(latin1);
  });
});

describe("file write-back when the file changed", () => {
  const rolled = () =>
    rollCycles(emptyState(), { lengthDays: 7, startedAt: START }, "2026-12-09").state;

  it("refuses when the line no longer holds the task", async () => {
    const tasks = parseList(NOTES, "notes", START).tasks;
    const edited = NOTES.replace("## work\r\n", "## work\r\n- [ ] A new first task\r\n");
    await writeFile(path, edited);
    const result = await updateTasks({
      store,
      config: config(),
      state: rolled(),
      tasks,
      taskIds: [id("Deploy to production")],
      done: true,
      now: NOW,
    });
    expect(result.problems).toEqual([
      expect.objectContaining({ taskId: id("Deploy to production"), code: "file_changed" }),
    ]);
    expect(await readFile(path, "utf8")).toBe(edited);
  });

  it("refuses when the file is gone", async () => {
    const tasks = parseList(NOTES, "notes", START).tasks;
    await rm(path);
    const result = await updateTasks({
      store,
      config: config(),
      state: rolled(),
      tasks,
      taskIds: [id("Deploy to production")],
      done: true,
      now: NOW,
    });
    expect(result.problems.map((p) => p.code)).toEqual(["file_changed"]);
    expect(result.changed).toEqual([]);
  });
});
