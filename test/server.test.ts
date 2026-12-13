import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { SERVER_INSTRUCTIONS } from "../src/instructions.js";
import { createServer, SERVER_NAME, SERVER_VERSION } from "../src/server.js";

async function connect() {
  const server = createServer({ home: "/nonexistent/river-test" });
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

describe("createServer", () => {
  it("completes the MCP handshake and identifies itself", async () => {
    const client = await connect();
    expect(client.getServerVersion()).toEqual({ name: SERVER_NAME, version: SERVER_VERSION });
    await client.close();
  });

  it("sends the instructions from the spec", async () => {
    const client = await connect();
    expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
    const spec = readFileSync(new URL("../docs/SPEC.md", import.meta.url), "utf8");
    const block = /### 6\.1 Server instructions\n\n```\n([\s\S]*?)\n```/.exec(spec)?.[1];
    expect(block).toBe(SERVER_INSTRUCTIONS);
    await client.close();
  });

  it("lists every tool, and the instructions name the ones the agent drives", async () => {
    const client = await connect();
    const names = (await client.listTools()).tools.map((tool) => tool.name).sort();
    expect(names).toEqual([
      "river_checkin",
      "river_pick_task",
      "river_set_cycle",
      "river_setup",
      "river_status",
      "river_sync_source",
      "river_update_tasks",
    ]);
    for (const name of names.filter((n) => n !== "river_set_cycle")) {
      expect(SERVER_INSTRUCTIONS).toContain(`\`${name}\``);
    }
    await client.close();
  });
});

describe("river prompt", () => {
  it("is listed as /river", async () => {
    const client = await connect();
    const { prompts } = await client.listPrompts();
    expect(prompts).toEqual([
      expect.objectContaining({
        name: "river",
        title: "River check-in",
        arguments: [expect.objectContaining({ name: "language", required: false })],
      }),
    ]);
    await client.close();
  });

  it.each([
    [{}, "Run my River check-in."],
    [{ language: "pt-BR" }, "Faça meu check-in do River."],
    [{ language: "pt" }, "Faça meu check-in do River."],
  ])("asks for the check-in with %j", async (args, text) => {
    const client = await connect();
    const prompt = await client.getPrompt({ name: "river", arguments: args });
    expect(prompt.messages).toEqual([{ role: "user", content: { type: "text", text } }]);
    await client.close();
  });
});

describe("rules snippet", () => {
  it("repeats the server instructions word for word", () => {
    const snippet = readFileSync(new URL("../adapters/rules/AGENTS.md", import.meta.url), "utf8");
    expect(snippet).toContain(`\n\n${SERVER_INSTRUCTIONS}\n`);
  });
});
