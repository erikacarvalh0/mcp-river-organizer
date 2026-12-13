import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { CONFIG_FILE, SNAPSHOTS_DIR, STATE_FILE } from "./paths.js";
import {
  type Config,
  configSchema,
  emptyState,
  SCHEMA_VERSION,
  type State,
  stateSchema,
} from "./schema.js";

export type StoreErrorCode = "invalid_json" | "invalid_schema" | "unsupported_version";

/**
 * Raw facts behind a StoreError, kept so user-facing messages can be built in any
 * language. `message` is an English summary for logs only.
 */
export interface StoreErrorDetails {
  /** invalid_json: the JSON parser's message (not translatable). */
  syntaxError?: string;
  /** invalid_schema: the validation issues. Custom ones carry `params.key` (see IssueKey). */
  issues?: z.core.$ZodIssue[];
  /** unsupported_version: the schema version found in the file. */
  foundVersion?: number;
  /** unsupported_version: the newest schema version this build reads. */
  supportedVersion?: number;
}

/**
 * A config or state file can't be used, or a value to save is invalid.
 * A file on disk is never overwritten when this is thrown.
 */
export class StoreError extends Error {
  constructor(
    readonly code: StoreErrorCode,
    readonly file: string,
    readonly details: StoreErrorDetails,
  ) {
    super(`${file}: ${summarize(code, details)}`);
    this.name = "StoreError";
  }
}

function summarize(code: StoreErrorCode, details: StoreErrorDetails): string {
  switch (code) {
    case "invalid_json":
      return `not valid JSON (${details.syntaxError})`;
    case "unsupported_version":
      return `written by a newer river-organizer (schema v${details.foundVersion}; this version reads v${details.supportedVersion}). Update river-organizer.`;
    case "invalid_schema":
      return `invalid contents\n${z.prettifyError({ issues: details.issues ?? [] })}`;
  }
}

/** Reads and writes River's config and state files inside one directory. */
export class Store {
  constructor(readonly home: string) {}

  get configPath(): string {
    return join(this.home, CONFIG_FILE);
  }

  get statePath(): string {
    return join(this.home, STATE_FILE);
  }

  /** Returns `null` when River has not been set up yet. */
  async loadConfig(): Promise<Config | null> {
    return this.load(this.configPath, configSchema);
  }

  /** Returns an empty state when none has been saved yet. */
  async loadState(): Promise<State> {
    return (await this.load(this.statePath, stateSchema)) ?? emptyState();
  }

  async saveConfig(config: Config): Promise<void> {
    await this.save(this.configPath, configSchema, config);
  }

  async saveState(state: State): Promise<void> {
    await this.save(this.statePath, stateSchema, state);
  }

  get snapshotsDir(): string {
    return join(this.home, SNAPSHOTS_DIR);
  }

  /** Where the content of a url or inline source's last snapshot is kept. */
  snapshotPath(sourceId: string): string {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(sourceId))
      throw new RangeError(`Invalid source id: ${sourceId}`);
    return join(this.snapshotsDir, `${sourceId}.md`);
  }

  /** The last snapshot's Markdown, or `null` if the source was never synced. */
  async loadSnapshot(sourceId: string): Promise<string | null> {
    try {
      return await readFile(this.snapshotPath(sourceId), "utf8");
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  /** Writes a snapshot atomically, readable by the user only. */
  async saveSnapshot(sourceId: string, content: string): Promise<void> {
    const file = this.snapshotPath(sourceId);
    await mkdir(this.snapshotsDir, { recursive: true, mode: 0o700 });
    await writeAtomic(file, content);
  }

  private async load<T>(file: string, schema: z.ZodType<T>): Promise<T | null> {
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
    return parse(file, raw, schema);
  }

  private async save<T>(file: string, schema: z.ZodType<T>, value: T): Promise<void> {
    // Refuse to replace a file we can't read: it may hold the user's only copy of their setup.
    await this.load(file, schema);

    const valid = validate(file, schema, value);
    await mkdir(this.home, { recursive: true, mode: 0o700 });
    await writeAtomic(file, `${JSON.stringify(valid, null, 2)}\n`);
  }
}

async function writeAtomic(file: string, content: string): Promise<void> {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, content, { mode: 0o600 });
  await rename(temp, file);
}

function parse<T>(file: string, raw: string, schema: z.ZodType<T>): T {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new StoreError("invalid_json", file, { syntaxError: (error as Error).message });
  }

  const version = (json as { version?: unknown } | null)?.version;
  if (typeof version === "number" && version > SCHEMA_VERSION) {
    throw new StoreError("unsupported_version", file, {
      foundVersion: version,
      supportedVersion: SCHEMA_VERSION,
    });
  }

  return validate(file, schema, json);
}

function validate<T>(file: string, schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new StoreError("invalid_schema", file, { issues: result.error.issues });
  }
  return result.data;
}

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}
