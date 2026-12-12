import { z } from "zod";
import { ISSUE_KEYS, type IssueKey, StoreError } from "../store/index.js";
import { t } from "./t.js";
import type { Lang } from "./types.js";

const ZOD_LOCALES = { en: z.locales.en, "pt-BR": z.locales.ptBR } as const;

/** Builds the user-facing text for a StoreError in the given language. */
export function formatStoreError(error: StoreError, lang: Lang): string {
  const { file, details } = error;
  switch (error.code) {
    case "invalid_json":
      return t("error.invalid_json", lang, { file, detail: details.syntaxError ?? "" });
    case "unsupported_version":
      return t("error.unsupported_version", lang, {
        file,
        found: details.foundVersion ?? "?",
        supported: details.supportedVersion ?? "?",
      });
    case "invalid_schema": {
      const issues = details.issues ?? [];
      const lines = issues.map(
        (issue) => `  • ${formatPath(issue.path, lang)}: ${issueText(issue, lang)}`,
      );
      return [
        t("error.invalid_schema", lang, { file, count: issues.length }),
        ...lines,
        t("error.file_untouched", lang),
      ].join("\n");
    }
  }
}

/** One validation issue as a sentence fragment, e.g. "use lowercase letters, digits and dashes". */
export function issueText(issue: z.core.$ZodIssue, lang: Lang): string {
  const params = (issue as { params?: Record<string, unknown> }).params;
  const key = params?.key;
  if (isIssueKey(key)) {
    const vars = Object.fromEntries(
      Object.entries(params ?? {}).filter(
        (entry): entry is [string, string | number] =>
          typeof entry[1] === "string" || typeof entry[1] === "number",
      ),
    );
    return t(`issue.${key}`, lang, vars);
  }
  const localized = ZOD_LOCALES[lang]().localeError(issue as never);
  return (typeof localized === "string" ? localized : localized?.message) ?? issue.message;
}

/** ["sources", 1, "origin", "url"] → "sources[1].origin.url" */
export function formatPath(path: readonly PropertyKey[], lang: Lang): string {
  if (path.length === 0) return t("path.root", lang);
  return path
    .map((segment, index) =>
      typeof segment === "number" ? `[${segment}]` : `${index === 0 ? "" : "."}${String(segment)}`,
    )
    .join("");
}

function isIssueKey(value: unknown): value is IssueKey {
  return (ISSUE_KEYS as readonly unknown[]).includes(value);
}
