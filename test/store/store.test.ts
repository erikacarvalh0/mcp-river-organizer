import { mkdtemp, readdir, readFile, rm, stat, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { type Config, emptyState, type State, Store, StoreError } from "../../src/store/index.js";

const validConfig: Config = {
  version: 1,
  language: "pt-BR",
  cycle: { lengthDays: 7, startedAt: "2026-12-07" },
  sources: [
    { id: "personal", type: "list", origin: { kind: "file", path: "~/notes/tasks.md" } },
    {
      id: "pending",
      type: "list",
      origin: { kind: "url", url: "https://claude.ai/artifact/abc123" },
      writeBack: "agent",
    },
    { id: "pasted", type: "list", origin: { kind: "inline" } },
  ],
};

const urlSource = validConfig.sources[1]!;

const validState: State = {
  version: 1,
  cycles: [
    {
      startedAt: "2026-12-07",
      endsAt: "2026-12-14",
      completions: { "personal:3f2a91c0": "2026-12-09T10:12:00Z" },
    },
  ],
  lastCheckinAt: "2026-12-12T09:01:00Z",
  snapshots: {
    pending: {
      syncedAt: "2026-12-12T09:00:40Z",
      via: "agent",
      contentHash: `sha256:${"a".repeat(64)}`,
      taskCount: 98,
      doneIds: ["pending:7c1e09ab"],
    },
  },
  localDone: { "pasted:91d2aa03": "2026-12-12T10:30:00Z" },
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
    expect(error.file).toBe(store.configPath);
    expect(error.message).toContain(store.configPath);
    expect(error.details.syntaxError).toBeTruthy();
  });

  it("names the invalid field", async () => {
    await writeRaw(
      "config.json",
      JSON.stringify({ ...validConfig, cycle: { lengthDays: 0, startedAt: "2026-12-07" } }),
    );
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    expect(error.message).toContain("cycle.lengthDays");
    expect(error.details.issues).toMatchObject([
      { code: "too_small", path: ["cycle", "lengthDays"], minimum: 1 },
    ]);
  });

  it("rejects duplicate source ids", async () => {
    const dup = {
      ...validConfig,
      sources: [
        validConfig.sources[0],
        { ...validConfig.sources[0], origin: { kind: "file", path: "other.md" } },
      ],
    };
    await writeRaw("config.json", JSON.stringify(dup));
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    expect(error.message).toContain('duplicate source id "personal"');
    expect(error.details.issues).toMatchObject([
      {
        code: "custom",
        path: ["sources", 1, "id"],
        params: { key: "duplicate_source_id", id: "personal" },
      },
    ]);
  });

  it("keys an invalid source id", async () => {
    const bad = { ...validConfig, sources: [{ ...validConfig.sources[0], id: "My Tasks" }] };
    await writeRaw("config.json", JSON.stringify(bad));
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    expect(error.details.issues).toMatchObject([
      { path: ["sources", 0, "id"], params: { key: "invalid_source_id" } },
    ]);
  });

  it("accepts any http(s) url", async () => {
    const config: Config = {
      ...validConfig,
      sources: [{ ...urlSource, origin: { kind: "url", url: "http://example.com/tasks.md" } }],
    };
    await store.saveConfig(config);
    expect(await store.loadConfig()).toEqual(config);
  });

  it("rejects a url that is not http(s)", async () => {
    const bad = {
      ...validConfig,
      sources: [{ ...urlSource, origin: { kind: "url", url: "file:///etc/passwd" } }],
    };
    await writeRaw("config.json", JSON.stringify(bad));
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    expect(error.details.issues).toMatchObject([
      { code: "invalid_format", path: ["sources", 0, "origin", "url"] },
    ]);
  });

  it("rejects an unknown origin kind", async () => {
    const bad = { ...validConfig, sources: [{ id: "x", type: "list", origin: { kind: "ftp" } }] };
    await writeRaw("config.json", JSON.stringify(bad));
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    expect(error.details.issues?.[0]?.path).toEqual(["sources", 0, "origin", "kind"]);
  });

  it("requires writeBack on url sources", async () => {
    const withoutWriteBack: Partial<typeof urlSource> = { ...urlSource };
    delete withoutWriteBack.writeBack;
    await writeRaw("config.json", JSON.stringify({ ...validConfig, sources: [withoutWriteBack] }));
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    expect(error.details.issues).toMatchObject([
      { path: ["sources", 0, "writeBack"], params: { key: "write_back_required" } },
    ]);
  });

  it("rejects writeBack on file and inline sources", async () => {
    const bad = {
      ...validConfig,
      sources: [
        { ...validConfig.sources[0], writeBack: "agent" },
        { ...validConfig.sources[2], writeBack: "local" },
      ],
    };
    await writeRaw("config.json", JSON.stringify(bad));
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    expect(error.details.issues).toMatchObject([
      { path: ["sources", 0, "writeBack"], params: { key: "write_back_url_only" } },
      { path: ["sources", 1, "writeBack"], params: { key: "write_back_url_only" } },
    ]);
  });

  it("rejects a config from a newer schema version", async () => {
    await writeRaw("config.json", JSON.stringify({ ...validConfig, version: 2 }));
    const error = await expectStoreError(store.loadConfig(), "unsupported_version");
    expect(error.message).toContain("Update river-organizer");
    expect(error.details).toEqual({ foundVersion: 2, supportedVersion: 1 });
  });

  it("never overwrites a corrupt file", async () => {
    await writeRaw("config.json", "{ nope");
    await expectStoreError(store.saveConfig(validConfig), "invalid_json");
    expect(await readFile(store.configPath, "utf8")).toBe("{ nope");
  });

  it("refuses to save an invalid config with the same error shape", async () => {
    const invalid = { ...validConfig, language: "fr" } as unknown as Config;
    const error = await expectStoreError(store.saveConfig(invalid), "invalid_schema");
    expect(error.details.issues).toMatchObject([{ code: "invalid_value", path: ["language"] }]);
    expect(await store.loadConfig()).toBeNull();
  });

  it("keeps issues that can be re-localized later (groundwork for RO-03)", async () => {
    await writeRaw(
      "config.json",
      JSON.stringify({ ...validConfig, cycle: { lengthDays: 0, startedAt: "2026-12-07" } }),
    );
    const error = await expectStoreError(store.loadConfig(), "invalid_schema");
    const [issue] = error.details.issues ?? [];
    const localized = z.locales.ptBR().localeError(issue as never);
    const text = typeof localized === "string" ? localized : localized?.message;
    expect(text).toMatch(/^Pequeno demais/);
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

  it("defaults localDone for a state written without it", async () => {
    const withoutLocalDone: Partial<State> = { ...validState };
    delete withoutLocalDone.localDone;
    await writeRaw("state.json", JSON.stringify(withoutLocalDone));
    expect((await store.loadState()).localDone).toEqual({});
  });

  it("rejects a snapshot with a malformed content hash", async () => {
    const bad = {
      ...validState,
      snapshots: { pending: { ...validState.snapshots.pending, contentHash: "md5:abc" } },
    };
    await writeRaw("state.json", JSON.stringify(bad));
    const error = await expectStoreError(store.loadState(), "invalid_schema");
    expect(error.details.issues?.[0]?.path).toEqual(["snapshots", "pending", "contentHash"]);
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

describe("snapshots", () => {
  it("saves and loads snapshot content with private permissions", async () => {
    const { mkdtemp, rm, stat } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const home = await mkdtemp(join(tmpdir(), "river-snap-"));
    const store = new Store(home);
    expect(await store.loadSnapshot("pending")).toBeNull();
    await store.saveSnapshot("pending", "- [ ] a\n");
    await store.saveSnapshot("pending", "- [x] a\n");
    expect(await store.loadSnapshot("pending")).toBe("- [x] a\n");
    expect((await stat(store.snapshotPath("pending"))).mode & 0o777).toBe(0o600);
    expect((await stat(store.snapshotsDir)).mode & 0o777).toBe(0o700);
    await rm(home, { recursive: true, force: true });
  });

  it("refuses source ids that could escape the snapshots directory", () => {
    const store = new Store("/tmp/river");
    for (const id of ["../config", "a/b", "", "Upper"]) {
      expect(() => store.snapshotPath(id)).toThrow(RangeError);
    }
  });
});
