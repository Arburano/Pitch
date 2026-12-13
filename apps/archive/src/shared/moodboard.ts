/**
 * Мудборд теми: чиста логіка (плитки з записів, секції стрічки, переміщення,
 * зміна розміру і нормалізація зон). Розкладка зберігається через `Vault.writeBoard`.
 */
import { type Board, type BoardGroup, groupAt, type TilePos } from "@study/vault";

export const MIN_GROUP_W = 240;
export const MIN_GROUP_H = 180;
export const DEFAULT_GROUP_W = 640;
export const DEFAULT_GROUP_H = 440;

export interface MoodMedia {
  file: string;
  mime?: string | undefined;
  role?: string | undefined;
}

export interface MoodItem {
  id: string;
  kind: string;
  createdAt: string;
  media: MoodMedia[];
}

export interface MoodTile {
  /** `<itemId>/<файл>` — стабільний ключ розкладки між пристроями. */
  key: string;
  itemId: string;
  createdAt: string;
  imageFile: string | null;
  videoFile: string | null;
  mime: string | null;
  isVideo: boolean;
}

export type MoodFilter = "all" | "photos" | "videos";

const isImage = (m: MoodMedia) => (m.mime ?? "").startsWith("image/");
const isVideoMime = (m: MoodMedia) => (m.mime ?? "").startsWith("video/");

/** Фото й відео записів, найновіші першими. Відео без файлу (лише прев'ю) теж відео. */
export function moodTiles(items: readonly MoodItem[]): MoodTile[] {
  const out: MoodTile[] = [];
  for (const item of items) {
    const thumb = item.media.find((m) => m.role === "thumbnail" && isImage(m));
    const videos = item.media.filter(isVideoMime);
    for (const v of videos) {
      out.push({
        key: `${item.id}/${v.file}`,
        itemId: item.id,
        createdAt: item.createdAt,
        imageFile: thumb?.file ?? null,
        videoFile: v.file,
        mime: v.mime ?? null,
        isVideo: true,
      });
    }
    if (videos.length === 0 && thumb && item.kind === "video") {
      out.push({
        key: `${item.id}/${thumb.file}`,
        itemId: item.id,
        createdAt: item.createdAt,
        imageFile: thumb.file,
        videoFile: null,
        mime: null,
        isVideo: true,
      });
    }
    for (const m of item.media) {
      if (!isImage(m) || m.role === "thumbnail") continue;
      out.push({
        key: `${item.id}/${m.file}`,
        itemId: item.id,
        createdAt: item.createdAt,
        imageFile: m.file,
        videoFile: null,
        mime: m.mime ?? null,
        isVideo: false,
      });
    }
  }
  return out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function filterTiles(tiles: readonly MoodTile[], filter: MoodFilter): MoodTile[] {
  if (filter === "all") return [...tiles];
  return tiles.filter((t) => (filter === "videos") === t.isVideo);
}

export interface FeedSection {
  kind: "all" | "group" | "ungrouped";
  groupId: string | null;
  /** Ім'я зони (може бути порожнім — UI покаже «Група»). */
  name: string;
  keys: string[];
}

/** Стрічка: за датою — одна секція; за зонами — у порядку y, x, поза зонами в кінці. */
export function feedSections(
  board: Board,
  keys: readonly string[],
  byGroup: boolean,
): FeedSection[] {
  if (!byGroup) return [{ kind: "all", groupId: null, name: "", keys: [...keys] }];
  const ordered = [...board.groups].sort((a, b) => a.y - b.y || a.x - b.x);
  const byId = new Map<string, string[]>();
  const ungrouped: string[] = [];
  for (const key of keys) {
    const pos = board.tiles[key];
    const g = pos ? groupAt(board, pos) : undefined;
    if (!g) ungrouped.push(key);
    else byId.set(g.id, [...(byId.get(g.id) ?? []), key]);
  }
  const out: FeedSection[] = [];
  for (const g of ordered) {
    const ks = byId.get(g.id);
    if (ks?.length) out.push({ kind: "group", groupId: g.id, name: g.name, keys: ks });
  }
  if (ungrouped.length) out.push({ kind: "ungrouped", groupId: null, name: "", keys: ungrouped });
  return out;
}

/** Ключі плиток, чий якір у зоні (їх тягнуть разом із нею). */
export function membersOf(board: Board, groupId: string): string[] {
  return Object.entries(board.tiles)
    .filter(([, pos]) => groupAt(board, pos)?.id === groupId)
    .map(([key]) => key);
}

export interface Normalized {
  board: Board;
  /** Зсув вмісту; полотно компенсує його, щоб вид не стрибав. */
  dx: number;
  dy: number;
}

/** Якщо щось пішло в мінус — зсуває все так, щоб мінімум став 0; інакше `null`. */
export function normalize(board: Board): Normalized | null {
  const minX = Math.min(
    0,
    ...board.groups.map((g) => g.x),
    ...Object.values(board.tiles).map((t) => t.x),
  );
  const minY = Math.min(
    0,
    ...board.groups.map((g) => g.y),
    ...Object.values(board.tiles).map((t) => t.y),
  );
  if (minX >= 0 && minY >= 0) return null;
  const dx = -minX;
  const dy = -minY;
  return {
    dx,
    dy,
    board: {
      ...board,
      groups: board.groups.map((g) => ({ ...g, x: g.x + dx, y: g.y + dy })),
      tiles: Object.fromEntries(
        Object.entries(board.tiles).map(([k, t]) => [k, { ...t, x: t.x + dx, y: t.y + dy }]),
      ),
    },
  };
}

export function moveTile(board: Board, key: string, dx: number, dy: number): Board {
  const t = board.tiles[key];
  if (!t) return board;
  return { ...board, tiles: { ...board.tiles, [key]: { ...t, x: t.x + dx, y: t.y + dy } } };
}

/** Зона зі своїми плитками; `members` — ключі, визначені на початку жесту. */
export function moveGroup(
  board: Board,
  groupId: string,
  dx: number,
  dy: number,
  members: readonly string[] = membersOf(board, groupId),
): Board {
  const tiles: Record<string, TilePos> = { ...board.tiles };
  for (const k of members) {
    const t = tiles[k];
    if (t) tiles[k] = { ...t, x: t.x + dx, y: t.y + dy };
  }
  return {
    ...board,
    groups: board.groups.map((g) => (g.id === groupId ? { ...g, x: g.x + dx, y: g.y + dy } : g)),
    tiles,
  };
}

export function resizeGroup(board: Board, groupId: string, dx: number, dy: number): Board {
  return {
    ...board,
    groups: board.groups.map((g) =>
      g.id === groupId
        ? { ...g, w: Math.max(MIN_GROUP_W, g.w + dx), h: Math.max(MIN_GROUP_H, g.h + dy) }
        : g,
    ),
  };
}

/** Нова зона 640×440 так, щоб центр видимої області був у її центрі (не лівіше/вище 0). */
export function addGroup(
  board: Board,
  id: string,
  name: string,
  center: { x: number; y: number },
): Board {
  const g: BoardGroup = {
    id,
    name,
    x: Math.max(0, center.x - DEFAULT_GROUP_W / 2),
    y: Math.max(0, center.y - DEFAULT_GROUP_H / 2),
    w: DEFAULT_GROUP_W,
    h: DEFAULT_GROUP_H,
  };
  return { ...board, groups: [...board.groups, g] };
}

export function renameGroup(board: Board, groupId: string, name: string): Board {
  return {
    ...board,
    groups: board.groups.map((g) => (g.id === groupId ? { ...g, name: name.trim() } : g)),
  };
}

/** Видаляє лише зону: плитки лишаються з позиціями і стають «без зони». */
export function removeGroup(board: Board, groupId: string): Board {
  return { ...board, groups: board.groups.filter((g) => g.id !== groupId) };
}

/** Ставить плитку в центр зони (кнопковий еквівалент перетягування в зону). */
export function moveTileToGroup(board: Board, key: string, groupId: string): Board {
  const g = board.groups.find((x) => x.id === groupId);
  const t = board.tiles[key];
  if (!g || !t) return board;
  return {
    ...board,
    tiles: { ...board.tiles, [key]: { ...t, x: g.x + (g.w - t.w) / 2, y: g.y + 40 } },
  };
}

/** Розмір полотна: `max(1200, правий край) + 1200` × `низ + 1200`. */
export function canvasSize(board: Board, bottom: number): { w: number; h: number } {
  const right = Math.max(
    1200,
    ...board.groups.map((g) => g.x + g.w),
    ...Object.values(board.tiles).map((t) => t.x + t.w),
  );
  return { w: right + 1200, h: bottom + 1200 };
}

/** Назва файла плитки без теки `media/`. */
export function tileName(tile: MoodTile): string {
  const f = tile.videoFile ?? tile.imageFile ?? "";
  return f.slice(f.lastIndexOf("/") + 1);
}
