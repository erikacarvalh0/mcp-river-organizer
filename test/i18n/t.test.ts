import { describe, expect, it } from "vitest";
import { resolveLanguage, t } from "../../src/i18n/index.js";

describe("t", () => {
  it("translates and fills placeholders", () => {
    expect(t("issue.duplicate_source_id", "en", { id: "notes" })).toBe(
      'the source id "notes" is already in use',
    );
    expect(t("issue.duplicate_source_id", "pt-BR", { id: "notes" })).toBe(
      'o id de fonte "notes" já está em uso',
    );
  });

  it("picks plural forms from count", () => {
    expect(t("error.invalid_schema", "en", { file: "c.json", count: 1 })).toBe(
      "c.json has 1 problem:",
    );
    expect(t("error.invalid_schema", "en", { file: "c.json", count: 3 })).toBe(
      "c.json has 3 problems:",
    );
    expect(t("error.invalid_schema", "pt-BR", { file: "c.json", count: 1 })).toBe(
      "c.json tem 1 problema:",
    );
    expect(t("error.invalid_schema", "pt-BR", { file: "c.json", count: 2 })).toBe(
      "c.json tem 2 problemas:",
    );
  });

  it("leaves unknown placeholders visible instead of dropping them", () => {
    expect(t("issue.duplicate_source_id", "en")).toBe('the source id "{id}" is already in use');
  });
});

describe("resolveLanguage", () => {
  it.each([
    ["pt-BR", undefined, "pt-BR"],
    ["pt", undefined, "pt-BR"],
    ["pt_BR", "en", "pt-BR"],
    ["en-US", "pt-BR", "en"],
    [undefined, "pt-BR", "pt-BR"],
    [undefined, "auto", "en"],
    ["fr", "auto", "en"],
    ["fr", "pt-BR", "pt-BR"],
    [undefined, undefined, "en"],
  ])("requested %s, configured %s → %s", (requested, configured, expected) => {
    expect(resolveLanguage(requested, configured)).toBe(expected);
  });
});
