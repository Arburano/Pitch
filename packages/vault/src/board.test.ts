import { describe, expect, it } from "vitest";
import { boardFromJson, boardToJson, roundAway } from "./board";

describe("boardToJson rounding", () => {
  it("rounds halves away from zero like Dart", () => {
    const json = boardToJson(
      {
        topicId: "t",
        groups: [{ id: "g", name: "n", x: 10.4, y: -2.5, w: 639.5, h: 440 }],
        tiles: { k: { x: 2.5, y: -0.5, w: 180 } },
      },
      "2026-12-13T00:00:00.000Z",
    );
    expect(json.groups).toEqual([{ id: "g", name: "n", x: 10, y: -3, w: 640, h: 440 }]);
    expect(json.tiles).toEqual({ k: { x: 3, y: -1, w: 180 } });
    expect(roundAway(-0.2)).toBe(0);
  });

  it("reads defaults and drops groups without id", () => {
    const b = boardFromJson("t", {
      groups: [{ id: "g1", x: 1, y: 2 }, { name: "no id" }],
      tiles: { a: { x: 1, y: 2 }, bad: 5 },
    });
    expect(b.groups).toEqual([{ id: "g1", name: "", x: 1, y: 2, w: 640, h: 440 }]);
    expect(b.tiles).toEqual({ a: { x: 1, y: 2, w: 180 } });
  });
});
