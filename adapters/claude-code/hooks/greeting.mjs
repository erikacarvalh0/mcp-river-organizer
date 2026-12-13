#!/usr/bin/env node
// UserPromptSubmit hook (SPEC §10.1). When the prompt is only a greeting, like
// "bom dia" or "Good morning, River! 🐶", it tells the agent to run River's
// check-in. Anything else passes through untouched. No dependencies, so the
// plugin works from its own folder.

import process from "node:process";
import { pathToFileURL } from "node:url";

const PT = String.raw`bom dia|boa tarde|boa noite|vamos come[çc]ar`;
const EN = String.raw`good (?:morning|afternoon|evening)|let['’]?s (?:start|begin)`;
const EMOJI = String.raw`(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|️|‍)`;

export const GREETING = new RegExp(
  String.raw`^\s*(${PT}|${EN})(?:,?\s*river)?\s*[!.?…]*\s*(?:${EMOJI}\s*)*$`,
  "u",
);
const PORTUGUESE = new RegExp(String.raw`^(?:${PT})$`, "u");

/**
 * The check-in language for a standalone greeting, or undefined for any other prompt.
 * @param {string} prompt
 * @returns {"pt-BR" | "en" | undefined}
 */
export function greetingLanguage(prompt) {
  const match = GREETING.exec(prompt.normalize("NFC").toLowerCase());
  if (!match) return undefined;
  return PORTUGUESE.test(match[1] ?? "") ? "pt-BR" : "en";
}

/**
 * The hook's stdout for a UserPromptSubmit payload, or "" to stay quiet.
 * @param {string} input
 * @returns {string}
 */
export function hookOutput(input) {
  let prompt;
  try {
    prompt = JSON.parse(input)?.prompt;
  } catch {
    return "";
  }
  if (typeof prompt !== "string") return "";
  const language = greetingLanguage(prompt);
  if (!language) return "";
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "UserPromptSubmit",
      additionalContext: `Standalone greeting detected: call the \`river_checkin\` tool now with language=${language}.`,
    },
  });
}

async function main() {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const output = hookOutput(input);
  if (output) process.stdout.write(output + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // A hook must never block the prompt: any failure just means no check-in.
  main().catch(() => process.exit(0));
}
