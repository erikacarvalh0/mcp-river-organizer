import { describe, expect, it } from "vitest";
import {
  BANNER,
  cleanText,
  displayWidth,
  filledCells,
  partOfDay,
  renderHeader,
  renderPriorities,
  renderProgress,
  shortDate,
  truncate,
} from "../../src/render/index.js";
import { fixedClock, type PriorityItem } from "../../src/services/index.js";
import type { Task } from "../../src/sources/index.js";

const lines = (text: string) => text.split("\n");

describe("banner", () => {
  it("draws River", () => {
    expect(BANNER).toMatchSnapshot();
  });

  it.each([
    ["2026-12-09T08:00:00Z", "UTC", "morning"],
    ["2026-12-09T11:59:00Z", "UTC", "morning"],
    ["2026-12-09T12:00:00Z", "UTC", "afternoon"],
    ["2026-12-09T17:59:00Z", "UTC", "afternoon"],
    ["2026-12-09T18:00:00Z", "UTC", "evening"],
    ["2026-12-09T00:30:00Z", "UTC", "morning"],
    // 20:00 in UTC is 17:00 in São Paulo.
    ["2026-12-09T20:00:00Z", "America/Sao_Paulo", "afternoon"],
  ])("%s in %s is %s", (iso, zone, part) => {
    expect(partOfDay(fixedClock(iso, zone))).toBe(part);
  });

  it("puts the greeting and cycle day under the banner", () => {
    const cycle = { startedAt: "2026-12-07", endsAt: "2026-12-14", completions: {} };
    const clock = fixedClock("2026-12-09T09:00:00Z");
    expect(lines(renderHeader(clock, cycle, "2026-12-09", "en")).slice(-2)).toEqual([
      "",
      " Good morning! Here's your cycle (day 3 of 7):",
    ]);
    expect(
      lines(renderHeader(fixedClock("2026-12-09T21:00:00Z"), cycle, "2026-12-09", "pt-BR")).at(-1),
    ).toBe(" Boa noite! Este é o seu ciclo (dia 3 de 7):");
  });
});

describe("renderProgress", () => {
  it("matches the spec example", () => {
    expect(
      lines(
        renderProgress(
          [
            { project: "travel", done: 2, total: 2, percent: 100 },
            { project: "career", done: 3, total: 5, percent: 60 },
            { project: "side-project", done: 0, total: 4, percent: 0 },
          ],
          "en",
        ),
      ),
    ).toEqual([
      " ✓ travel         ████████████████████  100%",
      " ◐ career         ████████████░░░░░░░░   60%",
      " ○ side-project   ░░░░░░░░░░░░░░░░░░░░    0%",
    ]);
  });

  it("truncates long names to 16 cells and hides empty projects", () => {
    expect(
      lines(
        renderProgress(
          [
            { project: "a very long project name", done: 1, total: 2, percent: 50 },
            { project: "empty", done: 0, total: 0, percent: 0 },
          ],
          "en",
        ),
      ),
    ).toEqual([" ◐ a very long pro…   ██████████░░░░░░░░░░   50%"]);
  });

  it("aligns names with accents and emoji by display width", () => {
    expect(
      lines(
        renderProgress(
          [
            { project: "Recolocação", done: 1, total: 1, percent: 100 },
            { project: "🐶 dog", done: 0, total: 1, percent: 0 },
          ],
          "en",
        ),
      ),
    ).toEqual([
      " ✓ Recolocação   ████████████████████  100%",
      " ○ 🐶 dog        ░░░░░░░░░░░░░░░░░░░░    0%",
    ]);
  });

  it("says so when there is nothing to show", () => {
    expect(renderProgress([], "pt-BR")).toBe(" Nenhuma tarefa neste ciclo ainda.");
  });

  it.each([
    [0, 0],
    [1, 1],
    [50, 10],
    [97, 19],
    [99, 19],
    [100, 20],
  ])("fills %i%% with %i cells", (percent, cells) => {
    expect(filledCells(percent)).toBe(cells);
  });
});

let line = 0;
const item = (text: string, extra: Partial<Task> = {}, flags = {}): PriorityItem => ({
  task: {
    id: `s:${text}`,
    sourceId: "s",
    project: "work",
    text,
    done: false,
    line: ++line,
    ...extra,
  },
  overdue: false,
  dueToday: false,
  ...flags,
});

describe("renderPriorities", () => {
  it("numbers tasks and aligns the tags", () => {
    const items = [
      item("Book hotel in Lisbon", { project: "travel", due: "2026-12-09" }, { dueToday: true }),
      item("Prep for interview", { project: "career", priority: 2 }),
      item("Pay the rent", { due: "2026-12-01", priority: 1 }, { overdue: true }),
      item("Renew passport", { project: "travel", due: "2026-12-20" }),
      item("Read a book"),
    ];
    expect(lines(renderPriorities(items, "en"))).toEqual([
      " Today's priorities",
      "  1. [travel] Book hotel in Lisbon   ⚠ due today",
      "  2. [career] Prep for interview     !2",
      "  3. [work] Pay the rent             ⚠ overdue · !1",
      "  4. [travel] Renew passport         due 12/20",
      "  5. [work] Read a book",
    ]);
  });

  it("speaks Portuguese", () => {
    const items = [
      item("Pagar o aluguel", { due: "2026-12-20" }),
      item("Ligar pro banco", {}, { overdue: true }),
    ];
    expect(lines(renderPriorities(items, "pt-BR"))).toEqual([
      " Prioridades de hoje",
      "  1. [work] Pagar o aluguel   até 20/12",
      "  2. [work] Ligar pro banco   ⚠ atrasada",
    ]);
  });

  it("pads numbers when there are ten or more and accepts a custom title", () => {
    const items = Array.from({ length: 10 }, (_, i) => item(`task ${i + 1}`));
    const out = lines(renderPriorities(items, "en", "Tomorrow's priorities"));
    expect(out[0]).toBe(" Tomorrow's priorities");
    expect(out[1]).toBe("   1. [work] task 1");
    expect(out[10]).toBe("  10. [work] task 10");
  });

  it("truncates long tasks and says when nothing is open", () => {
    const out = renderPriorities([item("x".repeat(80))], "en");
    expect(displayWidth(lines(out)[1]!)).toBe(2 + 3 + 48);
    expect(out.endsWith("…")).toBe(true);
    expect(renderPriorities([], "en")).toBe(" Today's priorities\n  Nothing open. Enjoy the day!");
  });

  it("prints task text from a source as one clean line", () => {
    const out = renderPriorities([item("Evil\u001B[31m red\u001B[0m\nnext‮line")], "en");
    expect(lines(out)[1]).toBe("  1. [work] Evil red next line");
  });
});

describe("text helpers", () => {
  it("measures display width", () => {
    expect(displayWidth("abc")).toBe(3);
    expect(displayWidth("ação")).toBe(4);
    expect(displayWidth("é")).toBe(1);
    expect(displayWidth("🐶")).toBe(2);
    expect(displayWidth("日本")).toBe(4);
  });

  it("truncates by cells without splitting graphemes", () => {
    expect(truncate("short", 10)).toBe("short");
    expect(truncate("abcdefgh", 5)).toBe("abcd…");
    expect(truncate("🐶🐶🐶", 4)).toBe("🐶…");
  });

  it("cleans control characters and ANSI escapes", () => {
    expect(cleanText("  a\tb\r\nc\u0007 \u001B]0;title\u0007d  ")).toBe("a b c d");
  });

  it("formats short dates per language", () => {
    expect(shortDate("2026-12-20", "en")).toBe("12/20");
    expect(shortDate("2026-12-20", "pt-BR")).toBe("20/12");
  });
});
