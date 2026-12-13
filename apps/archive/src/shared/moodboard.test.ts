import { type Board, boardBottom, groupAt, withPlaced } from "@study/vault";
import { describe, expect, it } from "vitest";
import fixtures from "../../../../docs/port/fixtures/ui-moodboard.json";
import {
  addGroup,
  canvasSize,
  feedSections,
  filterTiles,
  type MoodItem,
  type MoodTile,
  membersOf,
  moodTiles,
  moveGroup,
  moveTile,
  moveTileToGroup,
  normalize,
  removeGroup,
  resizeGroup,
} from "./moodboard";

// biome-ignore lint/suspicious/noExplicitAny: fixture file is untyped JSON
const fx: any = (fixtures as any).groups;

const board = (j: { groups?: Board["groups"]; tiles?: Board["tiles"] }): Board => ({
  topicId: "t",
  groups: j.groups ?? [],
  tiles: j.tiles ?? {},
});

describe("moodTiles", () => {
  for (const c of fx.moodTiles.filter((x: { input?: unknown }) => x.input)) {
    // Accepted decision: a video link without a file is a video tile (fixture says isVideo false).
    const expected = c.expected.map((e: MoodTile) =>
      e.key === "v2/thumb.jpg" ? { ...e, isVideo: true } : e,
    );
    it(c.name, () => {
      const got = moodTiles(c.input as MoodItem[]).map((t) => {
        const { createdAt: _c, ...rest } = t;
        return rest;
      });
      if (Array.isArray(c.expected) && typeof c.expected[0] === "string") {
        expect(got.map((t) => t.key)).toEqual(c.expected);
      } else {
        expect(got).toEqual(
          expected.map(({ imageFile, videoFile, ...r }: MoodTile) => ({
            ...r,
            imageFile,
            videoFile,
          })),
        );
      }
    });
  }

  it("filters by isVideo", () => {
    const tiles = moodTiles(fx.moodTiles[7].input);
    expect(filterTiles(tiles, "photos").map((t) => t.key)).toEqual(["p1/a.jpg"]);
    expect(filterTiles(tiles, "videos").map((t) => t.key)).toEqual([
      "v1/video.mp4",
      "v2/thumb.jpg",
    ]);
    expect(filterTiles(tiles, "all")).toHaveLength(3);
  });
});

describe("board geometry", () => {
  for (const c of fx.groupAt) {
    it(`groupAt: ${c.name}`, () => {
      expect(groupAt(board(c.input), c.input.tile)?.id ?? null).toBe(c.expected);
    });
  }
  for (const c of fx.boardBottom) {
    it(`bottom: ${c.name}`, () => expect(boardBottom(board(c.input))).toBe(c.expected));
  }
  for (const c of fx.withPlaced) {
    it(`withPlaced: ${c.name}`, () => {
      expect(withPlaced(board(c.input), c.input.keys).tiles).toEqual(c.expected);
    });
  }
});

describe("feed sections and members", () => {
  for (const c of fx.feedSections) {
    it(c.name, () => {
      const byGroup = c.input.groups.length > 0;
      const got = feedSections(board(c.input), c.input.tilesOrder, byGroup).map((s) => ({
        title:
          s.kind === "all" ? null : s.kind === "ungrouped" ? "moodUngrouped" : s.name || "Група",
        keys: s.keys,
      }));
      expect(got).toEqual(c.expected);
    });
  }
  it("membersOf", () => {
    const c = fx.membersOf[0];
    expect(membersOf(board(c.input), c.input.groupId)).toEqual(c.expected);
  });
});

describe("edits", () => {
  it("normalize shifts to zero", () => {
    const c = fx.normalize[0];
    const r = normalize(board(c.input));
    expect(r?.board.groups.map((g) => ({ id: g.id, x: g.x, y: g.y }))).toEqual(c.expected.groups);
    expect(r?.board.tiles).toEqual(c.expected.tiles);
    expect([-(r?.dx ?? 0), -(r?.dy ?? 0)]).toEqual(c.expected.viewportTranslate);
  });
  it("normalize no-op", () => expect(normalize(board(fx.normalize[1].input))).toBeNull());
  it("resizeGroup", () => {
    for (const c of fx.resizeGroup) {
      const b = board({ groups: [{ id: "g", name: "", x: 0, y: 0, ...c.input.group }] });
      const g = resizeGroup(b, "g", c.input.delta[0], c.input.delta[1]).groups[0];
      expect({ w: g?.w, h: g?.h }).toEqual(c.expected);
    }
  });
  it("addGroup", () => {
    for (const c of fx.addGroupPosition) {
      const [cx, cy] = c.input.viewportCenter;
      const g = addGroup(board({}), "n", "", { x: cx, y: cy }).groups[0];
      expect({ x: g?.x, y: g?.y, w: g?.w, h: g?.h }).toEqual(c.expected);
    }
  });
  it("moving a group carries its tiles, removing it keeps them", () => {
    const b = board({
      groups: [{ id: "g", name: "", x: 0, y: 0, w: 640, h: 440 }],
      tiles: { a: { x: 10, y: 10, w: 180 }, b: { x: 10, y: 1000, w: 180 } },
    });
    const moved = moveGroup(b, "g", 50, 5);
    expect(moved.tiles.a).toEqual({ x: 60, y: 15, w: 180 });
    expect(moved.tiles.b).toEqual(b.tiles.b);
    expect(removeGroup(moved, "g").tiles).toEqual(moved.tiles);
    expect(moveTile(b, "b", 1, 2).tiles.b).toEqual({ x: 11, y: 1002, w: 180 });
  });
  it("moveTileToGroup lands the anchor inside the zone", () => {
    const b = board({
      groups: [{ id: "g", name: "", x: 100, y: 100, w: 300, h: 200 }],
      tiles: { a: { x: 900, y: 900, w: 180 } },
    });
    const next = moveTileToGroup(b, "a", "g");
    expect(groupAt(next, next.tiles.a as never)?.id).toBe("g");
  });
  it("canvasSize", () => {
    expect(canvasSize(board({}), 0)).toEqual({ w: 2400, h: 1200 });
  });
});
