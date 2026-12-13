import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "../../src/server.js";
import { type Clock, fixedClock } from "../../src/services/index.js";
import { parseList } from "../../src/sources/index.js";
import { type Config, Store } from "../../src/store/index.js";

// Wednesday 2026-12-09, 09:00 in São Paulo: day 3 of the cycle that started on the 7th.
const CLOCK = fixedClock("2026-12-09T12:00:00Z", "America/Sao_Paulo");
const NOTES = [
  "# Notes",
  "",
  "## work",
  "### Launch — alta",
  "- [ ] Deploy to production (até 20/12)",
  "  Needs the DNS records first.",
  "  Ask the host about SSL.",
  "- [ ] Tidy the desk",
  "",
].join("\n");

let home: string;
let store: Store;
let path: string;

const config = (): Config => ({
  version: 1,
  language: "en",
  cycle: { lengthDays: 7, startedAt: "2026-12-07" },
  sources: [{ id: "notes", type: "list", origin: { kind: "file", path } }],
});
const ids = Object.fromEntries(
  parseList(NOTES, "notes", "2026-12-07").tasks.map((t) => [t.text, t.id]),
) as Record<string, string>;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "river-pick-"));
  store = new Store(home);
  path = join(home, "notes.md");
  await writeFile(path, NOTES);
  await store.saveConfig(config());
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown>, clock: Clock = CLOCK) {
  const server = createServer({ home, clock });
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

describe("river_pick_task", () => {
  it("returns the task's full context", async () => {
    const { text, isError } = await call("river_pick_task", {
      taskId: ids["Deploy to production"],
    });
    expect(isError).toBe(false);
    expect(text).toBe(
      [
        " Let's work on: [work] Deploy to production",
        "  Group: Launch",
        "  Due: 12/20 (2026-12-20)",
        "  Priority: !2",
        `  Source: notes (${path})`,
        "  Notes:",
        "    Needs the DNS records first.",
        "    Ask the host about SSL.",
      ].join("\n"),
    );
  });

  it("speaks Portuguese and skips what the task doesn't have", async () => {
    await store.saveConfig({
      ...config(),
      sources: [{ id: "pasted", type: "list", origin: { kind: "inline" } }],
    });
    await store.saveSnapshot("pasted", "- call mom\n");
    const id = parseList("- call mom\n", "pasted", "2026-12-07").tasks[0]!.id;
    const { text } = await call("river_pick_task", { taskId: id, language: "pt-BR" });
    expect(text).toBe(" Bora trabalhar em: [Inbox] call mom\n  Fonte: pasted");
  });

  it("rejects an unknown id", async () => {
    expect(await call("river_pick_task", { taskId: "notes:00000000" })).toEqual({
      text: "notes:00000000: there is no task with this id. Call river_status for the current list.",
      isError: true,
    });
  });
});

describe("river_set_cycle", () => {
  it("applies a new length from the next cycle", async () => {
    const { text } = await call("river_set_cycle", { lengthDays: 15 });
    expect(text).toBe(
      "Cycles now last 15 days, starting with the next one. The current one (day 3 of 7) runs until 12/13.",
    );
    expect((await store.loadConfig())!.cycle).toEqual({ lengthDays: 15, startedAt: "2026-12-07" });

    const nextWeek = fixedClock("2026-12-15T12:00:00Z", "America/Sao_Paulo");
    await call("river_status", {}, nextWeek);
    const spans = (await store.loadState()).cycles.map((c) => `${c.startedAt}..${c.endsAt}`);
    expect(spans).toEqual(["2026-12-07..2026-12-14", "2026-12-14..2026-12-29"]);
  });

  it("starts a new cycle today with restartNow", async () => {
    await call("river_status", {});
    const { text } = await call("river_set_cycle", {
      lengthDays: 30,
      restartNow: true,
      language: "pt-BR",
    });
    expect(text).toBe("Um novo ciclo de 30 dias começou hoje e vai até 07/01.");
    expect((await store.loadConfig())!.cycle).toEqual({ lengthDays: 30, startedAt: "2026-12-09" });
    const spans = (await store.loadState()).cycles.map((c) => `${c.startedAt}..${c.endsAt}`);
    expect(spans).toEqual(["2026-12-07..2026-12-09", "2026-12-09..2027-01-08"]);

    const status = await call("river_status", { language: "pt-BR" });
    expect(status.text).toContain("(dia 1 de 30)");
  });

  it.each([0, 366, 7.5])("refuses %s days", async (lengthDays) => {
    const { isError } = await call("river_set_cycle", { lengthDays });
    expect(isError).toBe(true);
    expect((await store.loadConfig())!.cycle.lengthDays).toBe(7);
  });

  it("asks for setup when there is no config", async () => {
    await rm(store.configPath);
    const { text, isError } = await call("river_set_cycle", { lengthDays: 7 });
    expect(isError).toBe(true);
    expect(text).toBe("River isn't set up yet. Run river_setup first.");
  });
});
