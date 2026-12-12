import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { CONFIG_FILE, STATE_FILE } from "./paths.js";
import {
  type Config,
  configSchema,
  emptyState,
  SCHEMA_VERSION,
  type State,
  stateSchema,
} from "./schema.js";

export type StoreErrorCode = "invalid_json" | "invalid_schema" | "unsupported_version";

/** A config or state file exists but can't be used. The file is left untouched. */
export class StoreError extends Error {
  constructor(
    readonly code: StoreErrorCode,
    readonly file: string,
    detail: string,
  ) {
    super(`${file}: ${detail}`);
    this.name = "StoreError";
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

    const valid = schema.parse(value);
    await mkdir(this.home, { recursive: true, mode: 0o700 });
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, `${JSON.stringify(valid, null, 2)}\n`, { mode: 0o600 });
    await rename(temp, file);
  }
}

function parse<T>(file: string, raw: string, schema: z.ZodType<T>): T {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new StoreError("invalid_json", file, `not valid JSON (${(error as Error).message})`);
  }

  const version = (json as { version?: unknown } | null)?.version;
  if (typeof version === "number" && version > SCHEMA_VERSION) {
    throw new StoreError(
      "unsupported_version",
      file,
      `written by a newer river-organizer (schema v${version}; this version reads v${SCHEMA_VERSION}). Update river-organizer.`,
    );
  }

  const result = schema.safeParse(json);
  if (!result.success) {
    throw new StoreError(
      "invalid_schema",
      file,
      `invalid contents\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}
