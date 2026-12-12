import { mkdtemp, readdir, readFile, rm, stat, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Config, emptyState, type State, Store, StoreError } from "../../src/store/index.js";

const validConfig: Config = {
  version: 1,
  language: "pt-BR",
  cycle: { lengthDays: 7, startedAt: "2026-12-07" },
  sources: [
    { id: "personal", type: "markdown", path: "~/notes/tasks.md" },
    { id: "pending", type: "claude-doc", url: "https://claude.ai/artifact/abc123" },
  ],
};

const validState: State = {
  version: 1,
  cycles: [
    {
      startedAt: "2026-12-07",
      endsAt: "2026-12-14",
      completions: { "personal:travel:3f2a91": "2026-12-09T10:12:00Z" },
    },
  ],
  lastCheckinAt: "2026-12-12T09:01:00Z",
  snapshots: { pending: { syncedAt: "2026-12-12T09:00:40Z", doneIds: ["abc.10"] } },
};

let root: string;
let home: string;
let store: Store;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "river-store-"));
  home = join(root, "nested", "river");
  store = new Store(home);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function writeRaw(file: string, content: string): Promise<void> {
  await mkdir(home, { recursive: true });
  await writeFile(join(home, file), content);
}

async function expectStoreError(promise: Promise<unknown>, code: StoreError["code"]) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(StoreError);
  expect((error as StoreError).code).toBe(code);
  return error as StoreError;
}

describe("Store: config", () => {
  it("returns null before setup", async () => {
    expect(await store.loadConfig()).toBeNull();
  });

  it("round-trips a config and creates the directory", async () => {
    await store.saveConfig(validConfig);
    expect(await store.loadConfig()).toEqual(validConfig);
  });

  it("keeps the files private to the user", async () => {
    await store.saveConfig(validConfig);
    expect((await stat(home)).mode & 0o777).toBe(0o700);
    expect((await stat(store.configPath)).mode & 0o777).toBe(0o600);
  });

  it("leaves no temporary files behind", async () => {
    await store.saveConfig(validConfig);
    await store.saveConfig({ ...validConfig, language: "en" });
    expect(await readdir(home)).toEqual(["config.json"]);
  });

  it("defaults language to auto", async () => {
    const withoutLanguage: Partial<Config> = { ...validConfig };
    delete withoutLanguage.language;
    await writeRaw("config.json", JSON.stringify(withoutLanguage));
    expect((await store.loadConfig())?.language).toBe("auto");
  });

  it("rejects invalid JSON with the file path", async () => {
    await writeRaw("config.json", "{ nope");
    const error = await expectStoreError(store.loadConfig(), "invalid_json");
    expect(error.message).toContain(store.configPath);
  });

  it("names the invalid field", async () => {
    await writeRaw(
      "config.json",
      JSON.stringify({ ...validConfig, cycle: { lengthDays: 0, startedAt: "2026-12-07" } }),
    );
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    expect(error.message).toContain("cycle.lengthDays");
  });

  it("rejects duplicate source ids", async () => {
    const dup = {
      ...validConfig,
      sources: [validConfig.sources[0], { ...validConfig.sources[0], path: "other.md" }],
    };
    await writeRaw("config.json", JSON.stringify(dup));
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    expect(error.message).toContain('duplicate source id "personal"');
  });

  it("rejects a claude-doc source that is not a claude.ai artifact link", async () => {
    const bad = {
      ...validConfig,
      sources: [{ id: "doc", type: "claude-doc", url: "https://example.com/doc" }],
    };
    await writeRaw("config.json", JSON.stringify(bad));
    await expectStoreError(store.loadConfig(), "invalid_schema");
  });

  it("rejects a config from a newer schema version", async () => {
    await writeRaw("config.json", JSON.stringify({ ...validConfig, version: 2 }));
    const error = await expectStoreError(store.loadConfig(), "unsupported_version");
    expect(error.message).toContain("Update river-organizer");
  });

  it("never overwrites a corrupt file", async () => {
    await writeRaw("config.json", "{ nope");
    await expectStoreError(store.saveConfig(validConfig), "invalid_json");
    expect(await readFile(store.configPath, "utf8")).toBe("{ nope");
  });

  it("refuses to save an invalid config", async () => {
    const invalid = { ...validConfig, language: "fr" } as unknown as Config;
    await expect(store.saveConfig(invalid)).rejects.toThrow();
    expect(await store.loadConfig()).toBeNull();
  });
});

describe("Store: state", () => {
  it("returns an empty state before anything is saved", async () => {
    expect(await store.loadState()).toEqual(emptyState());
  });

  it("round-trips a state", async () => {
    await store.saveState(validState);
    expect(await store.loadState()).toEqual(validState);
  });

  it("rejects a malformed completion timestamp", async () => {
    const bad = {
      ...validState,
      cycles: [{ ...validState.cycles[0], completions: { x: "yesterday" } }],
    };
    await writeRaw("state.json", JSON.stringify(bad));
    await expectStoreError(store.loadState(), "invalid_schema");
  });

  it("never overwrites a corrupt state file", async () => {
    await writeRaw("state.json", "[]");
    await expectStoreError(store.saveState(validState), "invalid_schema");
    expect(await readFile(store.statePath, "utf8")).toBe("[]");
  });
});
