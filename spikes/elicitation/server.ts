#!/usr/bin/env node
/**
 * RO-16 elicitation spike. Throwaway code: not part of `src/` and not published.
 *
 * A stdio MCP server with two tools:
 * - `spike_info` reports what the connected client declared (name, version and
 *   elicitation capability).
 * - `spike_elicit` sends one elicitation form, picked by `variant`, and returns
 *   the request and the raw answer so the result can be pasted into
 *   docs/notes/elicitation.md.
 *
 * Run it in Claude Code (Node 22.6+ for --experimental-strip-types):
 *   claude mcp add river-spike -- node --experimental-strip-types <repo>/spikes/elicitation/server.ts
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { ElicitRequestFormParams } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

type Form = ElicitRequestFormParams["requestedSchema"];

// Synthetic tasks only: this repo is public.
const TASKS = [
  { id: "travel:1a2b3c4d", title: "Book the train to the coast (due 20/12)" },
  { id: "travel:5e6f7a8b", title: "Renew the passport" },
  { id: "career:9c0d1e2f", title: "Update the portfolio README" },
  { id: "career:3a4b5c6d", title: "Send two applications" },
  { id: "side-project:7e8f9a0b", title: "Deploy the landing page to production" },
];

const LONG_TITLE =
  "A deliberately long task title that keeps going to see whether the client wraps it, " +
  "truncates it with an ellipsis, or lets it overflow the terminal width entirely";

function manyTasks(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `bulk:${String(i + 1).padStart(8, "0")}`,
    title: i === 3 ? LONG_TITLE : `Bulk task number ${i + 1}`,
  }));
}

const VARIANTS = {
  /** Multi-select with bare string values (spec 2025-11-25, UntitledMultiSelectEnumSchema). */
  multi_untitled: {
    message: "Anything done? Select tasks to mark as done.",
    requestedSchema: {
      type: "object",
      properties: {
        done: {
          type: "array",
          title: "Done tasks",
          items: { type: "string", enum: TASKS.map((t) => t.title) },
        },
      },
    },
  },
  /** Multi-select with ids as values and titles as labels (TitledMultiSelectEnumSchema). */
  multi_titled: {
    message: "Anything done? Select tasks to mark as done.",
    requestedSchema: {
      type: "object",
      properties: {
        done: {
          type: "array",
          title: "Done tasks",
          description: "Values are task ids; the labels are what you should see.",
          items: { anyOf: TASKS.map((t) => ({ const: t.id, title: t.title })) },
        },
      },
    },
  },
  /** 30 options, one of them very long: scrolling, wrapping and limits. */
  multi_many: {
    message: "Limits test: 30 options, the 4th has a very long title.",
    requestedSchema: {
      type: "object",
      properties: {
        done: {
          type: "array",
          title: "Done tasks",
          items: { anyOf: manyTasks(30).map((t) => ({ const: t.id, title: t.title })) },
        },
      },
    },
  },
  /** Multi-select with a default selection and min/max items. */
  multi_constraints: {
    message: "Pick 1 to 2 tasks. Two are preselected.",
    requestedSchema: {
      type: "object",
      properties: {
        done: {
          type: "array",
          title: "Done tasks",
          minItems: 1,
          maxItems: 2,
          items: { anyOf: TASKS.map((t) => ({ const: t.id, title: t.title })) },
          default: [TASKS[0]!.id, TASKS[2]!.id],
        },
      },
      required: ["done"],
    },
  },
  /** Single select with titles, as in "Want to work on something now?". */
  single_titled: {
    message: "Want to work on something now?",
    requestedSchema: {
      type: "object",
      properties: {
        task: {
          type: "string",
          title: "Task",
          oneOf: [
            ...TASKS.slice(0, 3).map((t) => ({ const: t.id, title: t.title })),
            { const: "none", title: "Not now" },
          ],
        },
      },
      required: ["task"],
    },
  },
  /** Fallback shape for clients without multi-select: one checkbox per task. */
  booleans: {
    message: "Anything done? (one checkbox per task)",
    requestedSchema: {
      type: "object",
      properties: Object.fromEntries(
        TASKS.map((t, i) => [`task_${i}`, { type: "boolean", title: t.title, default: false }]),
      ),
    },
  },
  /** Setup-like form: free text, number, single select and boolean together. */
  setup_form: {
    message: "Set up River (spike: nothing is saved).",
    requestedSchema: {
      type: "object",
      properties: {
        sources: {
          type: "string",
          title: "Task sources",
          description: "One path or link per line, or paste a list. Does Enter add a newline?",
        },
        cycle: {
          type: "string",
          title: "Cycle length",
          oneOf: [
            { const: "7", title: "7 days" },
            { const: "15", title: "15 days" },
            { const: "30", title: "30 days" },
            { const: "custom", title: "Custom" },
          ],
          default: "7",
        },
        customDays: { type: "integer", title: "Custom days", minimum: 1, maximum: 365 },
        writeBack: { type: "boolean", title: "Can River mark tasks as done there?" },
      },
      required: ["sources", "cycle"],
    },
  },
} satisfies Record<string, { message: string; requestedSchema: Form }>;

type Variant = keyof typeof VARIANTS;
const VARIANT_NAMES = Object.keys(VARIANTS) as [Variant, ...Variant[]];

const server = new McpServer({ name: "river-spike", version: "0.0.0" });

server.registerTool(
  "spike_info",
  {
    description: "RO-16 spike: shows what the connected MCP client declared about itself.",
  },
  async () => {
    const info = {
      client: server.server.getClientVersion(),
      capabilities: server.server.getClientCapabilities(),
    };
    return { content: [{ type: "text", text: JSON.stringify(info, null, 2) }] };
  },
);

server.registerTool(
  "spike_elicit",
  {
    description:
      "RO-16 spike: sends one elicitation form to the user and returns the raw answer. " +
      `Variants: ${VARIANT_NAMES.join(", ")}.`,
    inputSchema: { variant: z.enum(VARIANT_NAMES) },
  },
  async ({ variant }) => {
    const { message, requestedSchema } = VARIANTS[variant];
    const startedAt = Date.now();
    let outcome: unknown;
    try {
      outcome = await server.server.elicitInput({ message, requestedSchema });
    } catch (error) {
      outcome = { error: error instanceof Error ? error.message : String(error) };
    }
    const report = { variant, ms: Date.now() - startedAt, outcome };
    return { content: [{ type: "text", text: JSON.stringify(report, null, 2) }] };
  },
);

await server.connect(new StdioServerTransport());
