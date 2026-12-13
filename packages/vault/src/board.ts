/**
 * Мудборд теми: `boards/<topicId>.json` (schemas/board.schema.json).
 * Тут лише розкладка: іменовані групи (зони полотна) і де лежить кожна плитка.
 * Ключ плитки — `<itemId>/<media file>`; самі медіа лишаються в записах.
 */
import type { Json } from "./item";

export const BOARD_SCHEMA_VERSION = 1;
export const TILE_WIDTH = 180;

export interface BoardGroup {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TilePos {
  x: number;
  y: number;
  w: number;
}

export interface Board {
  topicId: string;
  groups: BoardGroup[];
  tiles: Record<string, TilePos>;
}

const num = (v: unknown, fallback = 0) => (typeof v === "number" ? v : fallback);

export function emptyBoard(topicId: string): Board {
  return { topicId, groups: [], tiles: {} };
}

export function boardFromJson(topicId: string, j: Json): Board {
  const groups = (Array.isArray(j.groups) ? j.groups : []).flatMap((g): BoardGroup[] => {
    if (!g || typeof g !== "object" || typeof (g as Json).id !== "string") return [];
    const o = g as Json;
    return [
      {
        id: o.id as string,
        name: typeof o.name === "string" ? o.name : "",
        x: num(o.x),
        y: num(o.y),
        w: num(o.w, 640),
        h: num(o.h, 440),
      },
    ];
  });
  const tiles: Record<string, TilePos> = {};
  const raw = j.tiles && typeof j.tiles === "object" ? (j.tiles as Json) : {};
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== "object") continue;
    const t = value as Json;
    tiles[key] = { x: num(t.x), y: num(t.y), w: num(t.w, TILE_WIDTH) };
  }
  return { topicId, groups, tiles };
}

/** Як Dart `roundToDouble`: половинки від нуля (-2.5 → -3), не до +∞. */
export function roundAway(v: number): number {
  return Math.sign(v) * Math.round(Math.abs(v)) || 0;
}

export function boardToJson(board: Board, updatedAt: string): Json {
  const r = roundAway;
  return {
    schemaVersion: BOARD_SCHEMA_VERSION,
    topicId: board.topicId,
    groups: board.groups.map((g) => ({
      id: g.id,
      name: g.name,
      x: r(g.x),
      y: r(g.y),
      w: r(g.w),
      h: r(g.h),
    })),
    tiles: Object.fromEntries(
      Object.entries(board.tiles).map(([k, t]) => [k, { x: r(t.x), y: r(t.y), w: r(t.w) }]),
    ),
    updatedAt,
  };
}

/** Група під якорем плитки (верхня з тих, що містять точку). */
export function groupAt(board: Board, pos: TilePos): BoardGroup | undefined {
  const ax = pos.x + pos.w / 2;
  const ay = pos.y + 24;
  for (let i = board.groups.length - 1; i >= 0; i--) {
    const g = board.groups[i];
    if (g && ax >= g.x && ax <= g.x + g.w && ay >= g.y && ay <= g.y + g.h) return g;
  }
  return undefined;
}

/** Найнижча точка груп і розміщених плиток. */
export function boardBottom(board: Board): number {
  return Math.max(
    0,
    ...board.groups.map((g) => g.y + g.h),
    ...Object.values(board.tiles).map((t) => t.y + t.w),
  );
}

/** Розміщує плитки без позиції рядками під усім іншим. */
export function withPlaced(board: Board, keys: Iterable<string>): Board {
  const missing = [...keys].filter((k) => !(k in board.tiles));
  if (missing.length === 0) return board;
  const perRow = 5;
  const step = TILE_WIDTH + 24;
  const isEmpty = Object.keys(board.tiles).length === 0 && board.groups.length === 0;
  const top = isEmpty ? 0 : boardBottom(board) + 80;
  const tiles = { ...board.tiles };
  missing.forEach((k, i) => {
    tiles[k] = {
      x: (i % perRow) * step,
      y: top + Math.floor(i / perRow) * (step + 40),
      w: TILE_WIDTH,
    };
  });
  return { ...board, tiles };
}
