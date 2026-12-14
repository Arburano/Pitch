import { describe, expect, it } from "vitest";
import { relinkPlan } from "./relink";

describe("relinkPlan", () => {
  it("maps note and folder path changes to ws.task.relink input", () => {
    expect(relinkPlan("notes.rename", { path: "A/Б.md", title: "В" }, { path: "A/В.md" })).toEqual({
      from: "A/Б.md",
      to: "A/В.md",
    });
    expect(relinkPlan("notes.move", { path: "A/Б", folder: "C" }, { path: "C/Б.md" })).toEqual({
      from: "A/Б.md",
      to: "C/Б.md",
    });
    expect(relinkPlan("notes.folder.rename", { path: "/A/", name: "Z" }, { path: "Z" })).toEqual({
      from: "A",
      to: "Z",
      prefix: true,
    });
    expect(
      relinkPlan("notes.folder.delete", { path: "A/B", mode: "moveToParent" }, { path: "A/B" }),
    ).toEqual({ from: "A/B", to: "A", prefix: true });
  });

  it("ignores unchanged paths, other commands and plain folder deletes", () => {
    expect(relinkPlan("notes.move", { path: "A/Б.md" }, { path: "A/Б.md" })).toBeNull();
    expect(relinkPlan("notes.update", { path: "A/Б.md" }, { path: "A/Б.md" })).toBeNull();
    expect(
      relinkPlan("notes.folder.delete", { path: "A", mode: "empty" }, { path: "A" }),
    ).toBeNull();
    expect(relinkPlan("notes.rename", {}, null)).toBeNull();
  });
});
