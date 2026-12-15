import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INBOX_PROJECT, ListParseError, parseList } from "../../src/sources/index.js";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/lists/${name}`, import.meta.url), "utf8");

const CYCLE_START = "2026-12-08";
const parse = (markdown: string, cycleStart = CYCLE_START) =>
  parseList(markdown, "src", cycleStart);
const texts = (markdown: string) => parse(markdown).tasks.map((t) => t.text);

describe("parseList: reference fixture", () => {
  const { tasks, warnings } = parseList(fixture("reference.md"), "pending", CYCLE_START);
  const byText = (text: string) => tasks.find((t) => t.text === text)!;

  it("finds every checkbox task, in order", () => {
    expect(tasks.map((t) => [t.project, t.group, t.text, t.done])).toEqual([
      ["side-project", "Website launch", "Deploy to production", false],
      ["side-project", "Website launch", "Buy the domain", true],
      ["side-project", "Website launch", "Write the privacy page", false],
      ["side-project", "Website launch", "Review it with a friend", false],
      ["side-project", "Newsletter", "Pick a mail provider", false],
      ["side-project", "Newsletter", "Draft the first issue", false],
      ["travel", "Coast trip", "Book the train", false],
      ["travel", "Coast trip", "Renew the passport (até 31/02)", true],
      ["travel", "Coast trip", "Book the train", false],
      ["career", undefined, "Update the portfolio README", false],
      ["career", undefined, "Send two applications", false],
    ]);
  });

  it("takes priority from heading words, and !n overrides it", () => {
    expect(byText("Deploy to production").priority).toBe(1);
    expect(byText("Write the privacy page").priority).toBe(3);
    expect(byText("Review it with a friend").priority).toBe(1);
    expect(byText("Draft the first issue").priority).toBe(3);
    expect(byText("Book the train").priority).toBe(2);
    expect(byText("Update the portfolio README").priority).toBe(1);
    expect(byText("Send two applications").priority).toBeUndefined();
  });

  it("reads due dates from tasks and inherits them from headings", () => {
    expect(byText("Deploy to production").due).toBe("2026-12-20");
    expect(byText("Pick a mail provider").due).toBe("2027-01-15");
    expect(byText("Book the train").due).toBe("2027-01-05");
    expect(byText("Draft the first issue").due).toBeUndefined();
  });

  it("keeps an invalid date in the text and warns", () => {
    expect(byText("Renew the passport (até 31/02)").due).toBe("2027-01-05");
    expect(warnings).toEqual([{ code: "invalid_due_date", line: 25, text: "(até 31/02)" }]);
  });

  it("collects indented lines as notes", () => {
    expect(byText("Deploy to production").notes).toBe(
      "Needs the new DNS records first.\nAsk the host about SSL.",
    );
    expect(byText("Buy the domain").notes).toBeUndefined();
  });

  it("numbers duplicate tasks in the same group", () => {
    const trains = tasks.filter((t) => t.text === "Book the train");
    expect(trains[1]!.id).toBe(`${trains[0]!.id}#2`);
  });

  it("records the 1-based line of each task", () => {
    expect(byText("Deploy to production").line).toBe(7);
    expect(byText("Send two applications").line).toBe(33);
  });
});

describe("parseList: plain bullets", () => {
  it("treats every list item as an open task when there is no checkbox", () => {
    const { tasks } = parse(fixture("plain.md"));
    expect(tasks.map((t) => [t.project, t.text, t.done])).toEqual([
      [INBOX_PROJECT, "Water the plants", false],
      [INBOX_PROJECT, "Call the plumber", false],
      [INBOX_PROJECT, "Return the library books", false],
      [INBOX_PROJECT, "Fix the bike light", false],
      [INBOX_PROJECT, "Pay the electricity bill", false],
      [INBOX_PROJECT, "Check the meter reading first", false],
    ]);
  });
});

describe("parseList: no list", () => {
  it("rejects content without tasks, ignoring code blocks", () => {
    expect(() => parse(fixture("no-list.md"))).toThrow(ListParseError);
    expect(() => parse("")).toThrow(expect.objectContaining({ code: "no_list_found" }));
  });

  it("rejects a list whose items are all empty", () => {
    expect(() => parse("- [ ]\n-")).toThrow(ListParseError);
  });
});

describe("parseList: headings", () => {
  it("uses a lone top heading on the first line as the title", () => {
    const { tasks } = parse("# Title\n\n## A\n- one\n## B\n- two");
    expect(tasks.map((t) => [t.project, t.group])).toEqual([
      ["A", undefined],
      ["B", undefined],
    ]);
  });

  it("treats repeated top headings as projects", () => {
    const { tasks } = parse("# A\n## G\n- one\n# B\n- two");
    expect(tasks.map((t) => [t.project, t.group])).toEqual([
      ["A", "G"],
      ["B", undefined],
    ]);
  });

  it("does not take a lone top heading as the title when content comes first", () => {
    const { tasks } = parse("- first\n# Only\n- second");
    expect(tasks.map((t) => t.project)).toEqual([INBOX_PROJECT, "Only"]);
  });

  it("puts tasks before any project heading in the Inbox", () => {
    const { tasks } = parse("# Title\n- early\n## A\n- later");
    expect(tasks.map((t) => t.project)).toEqual([INBOX_PROJECT, "A"]);
  });

  it("works with any heading depth", () => {
    const { tasks } = parse("### Q\n- zero\n### P\n#### G\n- one");
    expect(tasks[1]).toMatchObject({ project: "P", group: "G" });
  });

  it("cleans heading names", () => {
    const { tasks } = parse(
      [
        "Intro paragraph.",
        "## 2) Work - high (até 10/12) (1/4) ##",
        "### Front-end - urgent",
        "- one",
        "### Pré-venda — Média",
        "- two",
      ].join("\n"),
    );
    expect(tasks.map((t) => [t.project, t.group, t.priority, t.due])).toEqual([
      ["Work", "Front-end", 1, "2026-12-10"],
      ["Work", "Pré-venda", 3, "2026-12-10"],
    ]);
  });

  it("takes baixa and low off the heading name without setting a priority", () => {
    const { tasks } = parse("Intro.\n## A\n### Calls — baixa (1/3)\n- one\n### Mail - Low\n- two");
    expect(tasks.map((t) => [t.group, t.priority])).toEqual([
      ["Calls", undefined],
      ["Mail", undefined],
    ]);
  });

  it("keeps task ids when a group's priority word changes", () => {
    const id = (word: string) => parse(`Intro.\n## A\n### G — ${word}\n- x`).tasks[0]!.id;
    expect(new Set(["urgente", "alta", "média", "baixa"].map(id)).size).toBe(1);
  });

  it("does not take an unknown word after a dash as a priority", () => {
    const { tasks } = parse("Intro.\n## Trip — Lisbon\n- pack");
    expect(tasks[0]).toMatchObject({ project: "Trip — Lisbon" });
    expect(tasks[0]!.priority).toBeUndefined();
  });

  it("ignores headings inside code blocks", () => {
    const { tasks } = parse("Intro.\n## A\n```\n## B\n```\n- one");
    expect(tasks[0]!.project).toBe("A");
  });
});

describe("parseList: tasks and markers", () => {
  it("accepts every checkbox style", () => {
    const { tasks } = parse("- [ ] a\n* [x] b\n+ [X] c\n1. [ ] d\n- e");
    expect(tasks.map((t) => [t.text, t.done])).toEqual([
      ["a", false],
      ["b", true],
      ["c", true],
      ["d", false],
    ]);
  });

  it("removes markers and collapses whitespace", () => {
    const { tasks } = parse("- [ ] Pay   rent !2 due:2026-12-31\n- [ ] Call mom (until 15/12)");
    expect(tasks.map((t) => [t.text, t.priority, t.due])).toEqual([
      ["Pay rent", 2, "2026-12-31"],
      ["Call mom", undefined, "2026-12-15"],
    ]);
  });

  it("only treats !1 to !3 as standalone priority markers", () => {
    expect(texts("- Wow!1 great\n- !4 nope")).toEqual(["Wow!1 great", "!4 nope"]);
  });

  it("resolves DD/MM to the occurrence closest to the cycle start", () => {
    const due = (marker: string) => parse(`- task (até ${marker})`).tasks[0]!.due;
    expect(due("08/12")).toBe("2026-12-08");
    expect(due("07/12")).toBe("2026-12-07");
    expect(due("10/11")).toBe("2026-11-10");
    expect(due("08/06")).toBe("2027-06-08");
    expect(due("5/1")).toBe("2027-01-05");
    expect(due("29/02")).toBe("2028-02-29");
    expect(due("01/03/2026")).toBe("2026-03-01");
  });

  it("warns about invalid due: dates and keeps them in the text", () => {
    const { tasks, warnings } = parse("- Pay due:2026-02-30");
    expect(tasks[0]!.text).toBe("Pay due:2026-02-30");
    expect(tasks[0]!.due).toBeUndefined();
    expect(warnings).toEqual([{ code: "invalid_due_date", line: 1, text: "due:2026-02-30" }]);
  });

  it("skips empty items with a warning", () => {
    const { tasks, warnings } = parse("- [ ]\n- [ ] real");
    expect(tasks.map((t) => t.text)).toEqual(["real"]);
    expect(warnings).toEqual([{ code: "empty_task", line: 1, text: "- [ ]" }]);
  });

  it("ends notes at a line that is not indented", () => {
    const { tasks } = parse("- [ ] a\n  note one\n\n  note two\nparagraph\n  not a note");
    expect(tasks[0]!.notes).toBe("note one\nnote two");
  });

  it("handles CRLF line endings and a BOM", () => {
    const { tasks } = parse("\uFEFF# T\r\n## A\r\n- [ ] one\r\n  note\r\n");
    expect(tasks[0]).toMatchObject({ project: "A", text: "one", notes: "note", line: 3 });
  });
});

describe("parseList: ids", () => {
  it("hashes project, group and normalized text", () => {
    const hash = createHash("sha256").update("A\nG\nDo it").digest("hex").slice(0, 8);
    const { tasks } = parseList("# T\n## A\n### G\n- [ ]   Do   it !1", "work", CYCLE_START);
    expect(tasks[0]!.id).toBe(`work:${hash}`);
  });

  it("is stable when markers or checkbox state change", () => {
    const before = parse("## A\n- [ ] Do it").tasks[0]!.id;
    const after = parse("## A\n- [x] Do it !2 due:2026-12-24").tasks[0]!.id;
    expect(after).toBe(before);
  });

  it("differs between groups and between sources", () => {
    const [a, b] = parse("## A\n### G1\n- x\n### G2\n- x").tasks;
    expect(a!.id).not.toBe(b!.id);
    expect(parseList("- x", "one", CYCLE_START).tasks[0]!.id).not.toBe(
      parseList("- x", "two", CYCLE_START).tasks[0]!.id,
    );
  });
});
