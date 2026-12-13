import { describe, expect, it } from "vitest";
import {
  addDays,
  daysBetween,
  fixedClock,
  localDate,
  systemClock,
  today,
} from "../../src/services/index.js";

describe("clock", () => {
  it("decides today in the clock's time zone", () => {
    const instant = "2026-12-13T01:30:00Z";
    expect(today(fixedClock(instant))).toBe("2026-12-13");
    expect(today(fixedClock(instant, "America/Sao_Paulo"))).toBe("2026-12-12");
    expect(today(fixedClock(instant, "Asia/Tokyo"))).toBe("2026-12-13");
  });

  it("formats any date as YYYY-MM-DD", () => {
    expect(localDate(new Date("2027-01-05T12:00:00Z"), "UTC")).toBe("2027-01-05");
  });

  it("has a system clock with a time zone", () => {
    expect(systemClock.timeZone).not.toBe("");
    expect(today(systemClock)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("rejects an invalid fixed time", () => {
    expect(() => fixedClock("not a date")).toThrow(RangeError);
  });
});

describe("date arithmetic", () => {
  it("adds days across months, years and leap days", () => {
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2026-12-07", -7)).toBe("2026-11-30");
  });

  it("is not affected by daylight saving changes", () => {
    // Brazil and the US/EU change clocks around these dates; dates stay whole.
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2);
    expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2);
  });

  it("counts days in both directions", () => {
    expect(daysBetween("2026-12-07", "2026-12-14")).toBe(7);
    expect(daysBetween("2026-12-14", "2026-12-07")).toBe(-7);
    expect(daysBetween("2026-12-07", "2026-12-07")).toBe(0);
  });

  it("rejects malformed dates", () => {
    expect(() => addDays("2026-13-01", 1)).toThrow(RangeError);
    expect(() => daysBetween("12/07/2026", "2026-12-07")).toThrow(RangeError);
  });
});
