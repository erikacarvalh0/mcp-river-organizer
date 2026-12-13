import { stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { expandHome, type Source } from "../store/index.js";

/** One answer to "where are your tasks?", after River looked at it (SPEC §8). */
export type SourceEntry =
  | { kind: "url"; url: string }
  | { kind: "file"; path: string }
  | { kind: "inline"; content: string }
  | { kind: "invalid"; text: string; reason: "not_found" | "not_a_file" | "bad_url" };

const LIST_LINE = /^\s*(?:[-*+]|\d{1,9}[.)])\s+\S/;
const URL_START = /^https?:\/\//i;

/**
 * Reads the user's answer: links and file paths, one per line (several links on
 * one line also work), or a pasted list. Any list item in the text makes the
 * whole answer one pasted (inline) list.
 */
export async function interpretSources(answer: string): Promise<SourceEntry[]> {
  const text = answer.replace(/\r\n?/g, "\n").trim();
  if (text === "") return [];
  if (text.split("\n").some((line) => LIST_LINE.test(line))) {
    return [{ kind: "inline", content: `${text}\n` }];
  }

  const entries: SourceEntry[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^["'<]|[>"']$/g, "");
    if (line === "") continue;
    if (URL_START.test(line)) {
      for (const token of line.split(/[\s,]+/).filter(Boolean)) entries.push(toUrl(token));
    } else {
      entries.push(await toFile(line));
    }
  }
  return entries;
}

function toUrl(token: string): SourceEntry {
  try {
    const url = new URL(token);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("protocol");
    return { kind: "url", url: url.href };
  } catch {
    return { kind: "invalid", text: token, reason: "bad_url" };
  }
}

async function toFile(path: string): Promise<SourceEntry> {
  try {
    const info = await stat(expandHome(path));
    return info.isFile()
      ? { kind: "file", path }
      : { kind: "invalid", text: path, reason: "not_a_file" };
  } catch {
    return { kind: "invalid", text: path, reason: "not_found" };
  }
}

/** Turns valid entries into config sources with readable, unique ids. */
export function toSources(
  entries: SourceEntry[],
  canWriteBack: boolean,
): { source: Source; entry: SourceEntry }[] {
  const taken = new Set<string>();
  const unique = (base: string) => {
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return id;
  };

  return entries.flatMap((entry): { source: Source; entry: SourceEntry }[] => {
    switch (entry.kind) {
      case "url":
        return [
          {
            entry,
            source: {
              id: unique(slug(new URL(entry.url).hostname.replace(/^www\./, ""))),
              type: "list",
              origin: { kind: "url", url: entry.url },
              writeBack: canWriteBack ? "agent" : "local",
            },
          },
        ];
      case "file":
        return [
          {
            entry,
            source: {
              id: unique(slug(basename(entry.path, extname(entry.path)))),
              type: "list",
              origin: { kind: "file", path: entry.path },
            },
          },
        ];
      case "inline":
        return [
          { entry, source: { id: unique("pasted"), type: "list", origin: { kind: "inline" } } },
        ];
      case "invalid":
        return [];
    }
  });
}

/** A valid source id from any name: lowercase ASCII letters, digits and dashes. */
export function slug(name: string): string {
  const id = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/, "");
  return id || "source";
}
