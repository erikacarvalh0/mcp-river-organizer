export const LANGUAGES = ["en", "pt-BR"] as const;
export type Lang = (typeof LANGUAGES)[number];

/** A plain string, or plural forms selected by the `count` variable. */
export type Message = string | { one: string; other: string };

export type Vars = Record<string, string | number>;
