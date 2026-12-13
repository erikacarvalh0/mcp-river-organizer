import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SERVER_INSTRUCTIONS } from "./instructions.js";
import { registerRiverPrompt } from "./prompts/river.js";
import { type Clock, systemClock } from "./services/index.js";
import { riverHome, Store } from "./store/index.js";
import {
  registerCheckin,
  registerPickTask,
  registerSetCycle,
  registerSetup,
  registerStatus,
  registerSyncSource,
  registerUpdateTasks,
  type ToolContext,
} from "./tools/index.js";
import type { UrlOriginOptions } from "./sources/index.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

export const SERVER_NAME = "river-organizer";
export const SERVER_VERSION = pkg.version;

export interface ServerOptions {
  /** Data directory; defaults to `$RIVER_HOME` or `~/.river-organizer`. */
  home?: string;
  clock?: Clock;
  /** Options for reading url sources (tests shorten the timeout). */
  fetch?: UrlOriginOptions;
}

/** Builds the MCP server with its instructions, tools and prompt. */
export function createServer(options: ServerOptions = {}): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );
  const context: ToolContext = {
    store: new Store(options.home ?? riverHome()),
    clock: options.clock ?? systemClock,
  };
  registerSetup(server, context, options.fetch);
  registerCheckin(server, context, options.fetch);
  registerSyncSource(server, context);
  registerStatus(server, context, options.fetch);
  registerUpdateTasks(server, context, options.fetch);
  registerPickTask(server, context, options.fetch);
  registerSetCycle(server, context);
  registerRiverPrompt(server);
  return server;
}
