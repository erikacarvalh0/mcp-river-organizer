import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { formatStoreError, type Lang, resolveLanguage, t } from "../i18n/index.js";
import type { Clock } from "../services/index.js";
import { ListParseError } from "../sources/index.js";
import { type Config, type Store, StoreError } from "../store/index.js";

/** What every tool needs; tests pass a temporary store and a fixed clock. */
export interface ToolContext {
  store: Store;
  clock: Clock;
}

export function textResult(text: string, isError = false): CallToolResult {
  return isError
    ? { content: [{ type: "text", text }], isError: true }
    : { content: [{ type: "text", text }] };
}

/** Language for a tool's reply: the requested one, then the config's, then English. */
export function toolLanguage(requested: string | undefined, config: Config | null): Lang {
  return resolveLanguage(requested, config?.language);
}

/** Turns known failures into a localized error result; anything else is rethrown. */
export function errorResult(error: unknown, lang: Lang): CallToolResult {
  if (error instanceof StoreError) return textResult(formatStoreError(error, lang), true);
  if (error instanceof ListParseError) return textResult(t("error.no_list_found", lang), true);
  throw error;
}
