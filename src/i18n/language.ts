import type { Lang } from "./types.js";

/**
 * Picks the response language (spec §7): the language the agent detected in the
 * user's message, then the configured language (unless "auto"), then English.
 * Accepts loose tags such as "pt", "pt_BR" or "en-US".
 */
export function resolveLanguage(requested?: string, configured?: string): Lang {
  return toLang(requested) ?? toLang(configured) ?? "en";
}

function toLang(tag: string | undefined): Lang | undefined {
  const base = tag?.trim().toLowerCase().split(/[-_]/)[0];
  if (base === "pt") return "pt-BR";
  if (base === "en") return "en";
  return undefined;
}
