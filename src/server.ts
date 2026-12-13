import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type Clock, systemClock } from "./services/index.js";
import { riverHome, Store } from "./store/index.js";
import { registerSyncSource, type ToolContext } from "./tools/index.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

export const SERVER_NAME = "river-organizer";
export const SERVER_VERSION = pkg.version;

export interface ServerOptions {
  /** Data directory; defaults to `$RIVER_HOME` or `~/.river-organizer`. */
  home?: string;
  clock?: Clock;
}

/** Builds the MCP server. Tools, prompts and instructions are registered here as stories land. */
export function createServer(options: ServerOptions = {}): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const context: ToolContext = {
    store: new Store(options.home ?? riverHome()),
    clock: options.clock ?? systemClock,
  };
  registerSyncSource(server, context);
  return server;
}
