import { en, type MessageKey } from "./locales/en.js";
import { ptBR } from "./locales/pt-BR.js";
import type { Lang, Message, Vars } from "./types.js";

export const MESSAGES: Record<Lang, Record<MessageKey, Message>> = { en, "pt-BR": ptBR };

/**
 * Translates `key` into `lang`, replacing `{name}` placeholders with `vars`.
 * Plural messages pick their form from `vars.count`. Unknown placeholders are left as-is.
 */
export function t(key: MessageKey, lang: Lang, vars: Vars = {}): string {
  const message = MESSAGES[lang][key];
  const template = typeof message === "string" ? message : pluralForm(message, lang, vars.count);
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

function pluralForm(
  message: Exclude<Message, string>,
  lang: Lang,
  count: Vars[string] | undefined,
): string {
  const n = typeof count === "number" ? count : Number(count);
  return new Intl.PluralRules(lang).select(n) === "one" ? message.one : message.other;
}
