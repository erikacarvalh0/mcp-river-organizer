import { describe, expect, it } from "vitest";
import { parseList, toggleCheckbox } from "../../src/sources/index.js";

const START = "2026-12-07";
const DOC =
  "# Doc\r\n\r\n## work\r\n- [ ] Write the report !1\r\n  a note\r\n* [X] Send it\r\n- plain\r\n";
const task = (content: string, text: string) =>
  parseList(content, "src", START).tasks.find((t) => t.text === text)!;

describe("toggleCheckbox", () => {
  it("changes only the box on the task's line, keeping line endings", () => {
    const result = toggleCheckbox(DOC, task(DOC, "Write the report"), true, "src", START);
    expect(result).toEqual({ content: DOC.replace("- [ ] Write", "- [x] Write") });
  });

  it("unchecks an uppercase X and round-trips to the original bytes", () => {
    const unchecked = toggleCheckbox(DOC, task(DOC, "Send it"), false, "src", START);
    if (!("content" in unchecked)) throw new Error("expected content");
    expect(unchecked.content).toBe(DOC.replace("* [X] Send", "* [ ] Send"));
    const write = toggleCheckbox(DOC, task(DOC, "Write the report"), true, "src", START);
    if (!("content" in write)) throw new Error("expected content");
    const back = toggleCheckbox(write.content, task(DOC, "Write the report"), false, "src", START);
    expect(back).toEqual({ content: DOC });
  });

  it("refuses when the line no longer holds the task", () => {
    const target = task(DOC, "Write the report");
    const moved = DOC.replace("## work\r\n", "## work\r\n- [ ] A new first task\r\n");
    expect(toggleCheckbox(moved, target, true, "src", START)).toEqual({ error: "line_changed" });
    const renamed = DOC.replace("Write the report", "Write the summary");
    expect(toggleCheckbox(renamed, target, true, "src", START)).toEqual({ error: "line_changed" });
    expect(toggleCheckbox("no list", target, true, "src", START)).toEqual({
      error: "line_changed",
    });
  });

  it("reports items without a checkbox", () => {
    const plain = "- water the plants\n- call mom\n";
    expect(toggleCheckbox(plain, task(plain, "call mom"), true, "src", START)).toEqual({
      error: "not_checkbox",
    });
  });
});
