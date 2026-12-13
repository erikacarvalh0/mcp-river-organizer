import { describe, expect, it } from "vitest";
import { LANGUAGES, MESSAGES, type Message } from "../../src/i18n/index.js";
import { PARSE_WARNING_CODES } from "../../src/sources/index.js";
import { ISSUE_KEYS } from "../../src/store/index.js";

const placeholders = (message: Message): string[] => {
  const text = typeof message === "string" ? message : `${message.one} ${message.other}`;
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].sort();
};

const reference = MESSAGES.en;

describe("message catalog", () => {
  it.each(LANGUAGES)("%s has exactly the same keys as en", (lang) => {
    expect(Object.keys(MESSAGES[lang]).sort()).toEqual(Object.keys(reference).sort());
  });

  it.each(LANGUAGES)("%s has no empty messages", (lang) => {
    for (const [key, message] of Object.entries(MESSAGES[lang])) {
      const forms = typeof message === "string" ? [message] : [message.one, message.other];
      for (const form of forms) expect(form.trim(), `${lang}:${key}`).not.toBe("");
    }
  });

  it.each(LANGUAGES)("%s uses the same placeholders as en in every message", (lang) => {
    for (const [key, message] of Object.entries(reference)) {
      const translated = MESSAGES[lang][key as keyof typeof reference];
      expect(placeholders(translated), `${lang}:${key}`).toEqual(placeholders(message));
      expect(typeof translated, `${lang}:${key} plural shape`).toBe(typeof message);
    }
  });

  it("has a message for every validation issue key", () => {
    for (const key of ISSUE_KEYS) expect(reference).toHaveProperty(`issue.${key}`);
  });

  it("has a message for every parse warning and for no_list_found", () => {
    for (const code of PARSE_WARNING_CODES) expect(reference).toHaveProperty(`warning.${code}`);
    expect(reference).toHaveProperty("error.no_list_found");
  });
});
