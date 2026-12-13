import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveLanguage, t } from "../i18n/index.js";

/** The `river` prompt (SPEC §6.3), shown as `/river` by clients that support prompts. */
export function registerRiverPrompt(server: McpServer): void {
  server.registerPrompt(
    "river",
    {
      title: "River check-in",
      description: "Run your daily River check-in.",
      argsSchema: {
        language: z.string().optional().describe('"pt-BR" or "en". Defaults to English.'),
      },
    },
    ({ language }) => ({
      messages: [
        {
          role: "user",
          content: { type: "text", text: t("prompt.river", resolveLanguage(language)) },
        },
      ],
    }),
  );
}
