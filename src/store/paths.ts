import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const CONFIG_FILE = "config.json";
export const STATE_FILE = "state.json";
export const SNAPSHOTS_DIR = "snapshots";

/** Expands a leading `~` to the user's home directory. */
export function expandHome(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  return path;
}

/** River's data directory: `$RIVER_HOME`, or `~/.river-organizer`. */
export function riverHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.RIVER_HOME?.trim();
  return resolve(expandHome(override || join(homedir(), ".river-organizer")));
}
