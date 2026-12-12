import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expandHome, riverHome } from "../../src/store/index.js";

describe("riverHome", () => {
  it("defaults to ~/.river-organizer", () => {
    expect(riverHome({})).toBe(join(homedir(), ".river-organizer"));
  });

  it("uses RIVER_HOME when set", () => {
    expect(riverHome({ RIVER_HOME: "/tmp/river" })).toBe("/tmp/river");
  });

  it("expands ~ in RIVER_HOME", () => {
    expect(riverHome({ RIVER_HOME: "~/river-dev" })).toBe(join(homedir(), "river-dev"));
  });

  it("ignores a blank RIVER_HOME", () => {
    expect(riverHome({ RIVER_HOME: "  " })).toBe(join(homedir(), ".river-organizer"));
  });
});

describe("expandHome", () => {
  it("leaves other paths alone", () => {
    expect(expandHome("/abs/tasks.md")).toBe("/abs/tasks.md");
    expect(expandHome("notes/~/tasks.md")).toBe("notes/~/tasks.md");
  });
});
