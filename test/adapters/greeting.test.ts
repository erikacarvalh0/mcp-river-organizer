import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { greetingLanguage, hookOutput } from "../../adapters/claude-code/hooks/greeting.mjs";

const ROOT = new URL("../../adapters/claude-code/", import.meta.url);
const HOOK = fileURLToPath(new URL("hooks/greeting.mjs", ROOT));
const json = (path: string, base = ROOT) => JSON.parse(readFileSync(new URL(path, base), "utf8"));

describe("greetingLanguage", () => {
  it.each([
    ["bom dia", "pt-BR"],
    ["Bom dia, River! 🐶", "pt-BR"],
    ["  boa tarde  ", "pt-BR"],
    ["Boa noite!!", "pt-BR"],
    ["BOA NOITE RIVER", "pt-BR"],
    ["vamos começar", "pt-BR"],
    ["Vamos comecar?", "pt-BR"],
    ["bom dia ☀️", "pt-BR"],
    ["bom dia 👋🏽", "pt-BR"],
    ["bom dia, river 👩‍💻", "pt-BR"],
    ["bom dia…", "pt-BR"],
    ["good morning.", "en"],
    ["Good afternoon, River", "en"],
    ["good evening!", "en"],
    ["let's start", "en"],
    ["Let’s begin!", "en"],
    ["lets start", "en"],
  ])("%j starts the check-in in %s", (prompt, language) => {
    expect(greetingLanguage(prompt)).toBe(language);
  });

  it.each([
    "bom dia, me ajuda com o deploy",
    "good morning team, review this PR",
    "bom dia\nme ajuda com o deploy",
    "bom diaaa",
    "bom dia 2",
    "o bom dia",
    "good morning river, what's next?",
    "let's start the migration",
    "vamos começar o deploy",
    "good night",
    "boa",
    "river",
    "",
    "status?",
    "como estão minhas tarefas?",
  ])("%j is left alone", (prompt) => {
    expect(greetingLanguage(prompt)).toBeUndefined();
  });
});

describe("hookOutput", () => {
  it("asks for the check-in on a greeting", () => {
    expect(JSON.parse(hookOutput(JSON.stringify({ prompt: "Bom dia, River! 🐶" })))).toEqual({
      hookSpecificOutput: {
        hookEventName: "UserPromptSubmit",
        additionalContext:
          "Standalone greeting detected: call the `river_checkin` tool now with language=pt-BR.",
      },
    });
  });

  it.each([
    JSON.stringify({ prompt: "fix the build" }),
    JSON.stringify({ session_id: "x" }),
    JSON.stringify({ prompt: 42 }),
    "null",
    "not json",
    "",
  ])("stays quiet for %j", (input) => {
    expect(hookOutput(input)).toBe("");
  });
});

describe("the hook script", () => {
  const run = (input: string) =>
    spawnSync(process.execPath, [HOOK], { input, encoding: "utf8", timeout: 10_000 });

  it("prints the context for a greeting and exits 0", () => {
    const { status, stdout } = run(JSON.stringify({ prompt: "good morning", cwd: "/tmp" }));
    expect(status).toBe(0);
    expect(JSON.parse(stdout).hookSpecificOutput.additionalContext).toContain("language=en");
  });

  it("prints nothing for other prompts and bad input, and still exits 0", () => {
    for (const input of [JSON.stringify({ prompt: "refactor this" }), "{oops"]) {
      const { status, stdout } = run(input);
      expect(status).toBe(0);
      expect(stdout).toBe("");
    }
  });
});

describe("plugin files", () => {
  it("points the hook at the script inside the plugin", () => {
    const hooks = json("hooks/hooks.json");
    expect(hooks.hooks.UserPromptSubmit[0].hooks[0]).toMatchObject({
      type: "command",
      command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/greeting.mjs"',
    });
  });

  it("names the server and the package it runs", () => {
    const pkg = json("../../package.json");
    expect(json(".mcp.json").mcpServers.river.args).toEqual(["-y", pkg.name]);
    expect(json(".claude-plugin/plugin.json").name).toBe("river-organizer");
  });

  it("is listed in the repo's marketplace", () => {
    const market = json("../../.claude-plugin/marketplace.json");
    expect(market.plugins).toEqual([
      expect.objectContaining({ name: "river-organizer", source: "./adapters/claude-code" }),
    ]);
  });
});
