import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { interpretSources, slug, toSources } from "../../src/services/index.js";

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "river-setup-"));
  await writeFile(join(dir, "Tarefas da Semana.md"), "- a\n");
  await mkdir(join(dir, "folder"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("interpretSources", () => {
  it("reads links and file paths, one per line", async () => {
    const file = join(dir, "Tarefas da Semana.md");
    expect(
      await interpretSources(
        `https://example.com/doc\n\n  "${file}"  \nhttps://a.dev/x https://b.dev/y`,
      ),
    ).toEqual([
      { kind: "url", url: "https://example.com/doc" },
      { kind: "file", path: file },
      { kind: "url", url: "https://a.dev/x" },
      { kind: "url", url: "https://b.dev/y" },
    ]);
  });

  it("treats any text with list items as one pasted list", async () => {
    expect(await interpretSources("My week\r\n- call mom\r\n- [ ] pay rent")).toEqual([
      { kind: "inline", content: "My week\n- call mom\n- [ ] pay rent\n" },
    ]);
  });

  it("reports what it can't use", async () => {
    expect(
      await interpretSources(
        `${join(dir, "missing.md")}\n${join(dir, "folder")}\nhttps://exa mple`,
      ),
    ).toEqual([
      { kind: "invalid", text: join(dir, "missing.md"), reason: "not_found" },
      { kind: "invalid", text: join(dir, "folder"), reason: "not_a_file" },
      { kind: "url", url: "https://exa/" },
      { kind: "invalid", text: "mple", reason: "bad_url" },
    ]);
  });

  it("returns nothing for an empty answer", async () => {
    expect(await interpretSources("  \n ")).toEqual([]);
  });
});

describe("toSources", () => {
  it("names sources after the host, file or 'pasted', uniquely", () => {
    const sources = toSources(
      [
        { kind: "url", url: "https://www.example.com/a" },
        { kind: "url", url: "https://example.com/b" },
        { kind: "file", path: "~/notes/Tarefas da Semana.md" },
        { kind: "inline", content: "- a\n" },
        { kind: "invalid", text: "x", reason: "not_found" },
      ],
      true,
    ).map((p) => p.source);
    expect(sources).toEqual([
      {
        id: "example-com",
        type: "list",
        origin: { kind: "url", url: "https://www.example.com/a" },
        writeBack: "agent",
      },
      {
        id: "example-com-2",
        type: "list",
        origin: { kind: "url", url: "https://example.com/b" },
        writeBack: "agent",
      },
      {
        id: "tarefas-da-semana",
        type: "list",
        origin: { kind: "file", path: "~/notes/Tarefas da Semana.md" },
      },
      { id: "pasted", type: "list", origin: { kind: "inline" } },
    ]);
  });

  it("keeps links local-only unless River may write there", () => {
    const [pair] = toSources([{ kind: "url", url: "https://example.com/" }], false);
    expect(pair!.source.writeBack).toBe("local");
  });
});

describe("slug", () => {
  it.each([
    ["Recolocação 2027", "recolocacao-2027"],
    ["claude.ai", "claude-ai"],
    ["--Hello__World--", "hello-world"],
    ["日本", "source"],
    ["a".repeat(40), "a".repeat(32)],
  ])("%s → %s", (name, id) => {
    expect(slug(name)).toBe(id);
  });
});
