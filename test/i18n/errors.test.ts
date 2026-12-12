import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatPath, formatStoreError } from "../../src/i18n/index.js";
import { Store, StoreError } from "../../src/store/index.js";

let home: string;
let store: Store;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "river-i18n-"));
  store = new Store(home);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function errorFor(content: string): Promise<StoreError> {
  await mkdir(home, { recursive: true });
  await writeFile(store.configPath, content);
  try {
    await store.loadConfig();
  } catch (error) {
    if (error instanceof StoreError) return error;
    throw error;
  }
  throw new Error("expected a StoreError");
}

const base = { version: 1, cycle: { lengthDays: 7, startedAt: "2026-12-07" } };

describe("formatStoreError", () => {
  it("explains invalid JSON in both languages", async () => {
    const error = await errorFor("{ nope");
    expect(formatStoreError(error, "en")).toMatch(/is not valid JSON .*Fix or delete the file/);
    expect(formatStoreError(error, "pt-BR")).toMatch(/não é um JSON válido .*Corrija ou apague/);
    expect(formatStoreError(error, "pt-BR")).toContain(store.configPath);
  });

  it("explains a newer format version", async () => {
    const error = await errorFor(JSON.stringify({ ...base, version: 3, sources: [] }));
    expect(formatStoreError(error, "pt-BR")).toContain("(formato v3; esta versão lê até a v1)");
  });

  it("lists every validation problem, translated, with field paths", async () => {
    const config = {
      ...base,
      cycle: { lengthDays: 0, startedAt: "2026-12-07" },
      sources: [
        { id: "notes", type: "list", origin: { kind: "file", path: "a.md" } },
        { id: "notes", type: "list", origin: { kind: "file", path: "b.md" } },
        { id: "doc", type: "list", origin: { kind: "url", url: "https://example.com" } },
      ],
    };
    const error = await errorFor(JSON.stringify(config));

    expect(formatStoreError(error, "pt-BR")).toBe(
      [
        `${store.configPath} tem 3 problemas:`,
        "  • cycle.lengthDays: Pequeno demais: esperava que o número fosse >= 1",
        '  • sources[2].writeBack: fontes de link precisam de writeBack: "agent" ou "local"',
        '  • sources[1].id: o id de fonte "notes" já está em uso',
        "O River não alterou este arquivo.",
      ].join("\n"),
    );

    expect(formatStoreError(error, "en")).toBe(
      [
        `${store.configPath} has 3 problems:`,
        "  • cycle.lengthDays: Too small: expected number to be >=1",
        '  • sources[2].writeBack: link sources need writeBack: "agent" or "local"',
        '  • sources[1].id: the source id "notes" is already in use',
        "River did not change this file.",
      ].join("\n"),
    );
  });
});

describe("formatPath", () => {
  it("formats nested paths and the root", () => {
    expect(formatPath(["sources", 1, "origin", "url"], "en")).toBe("sources[1].origin.url");
    expect(formatPath([], "pt-BR")).toBe("(arquivo inteiro)");
  });
});
