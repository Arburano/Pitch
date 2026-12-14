import type { FolderNode } from "@study/notes-module";
import { daysBetween, deviceTimeZone, localDateOf } from "@study/workspace-module";
import type { Locale, TFunction } from "../i18n";
import { dayMonth, weekdayShort } from "./format";

/** «09:05» у поясі `tz`, 24-годинний формат. */
function clockIn(ms: number, locale: Locale, tz: string): string {
  return new Intl.DateTimeFormat(locale === "uk" ? "uk-UA" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: tz,
  }).format(new Date(ms));
}

/** Дата нотатки в списку: сьогодні — «11:42», учора — «Учора», цього тижня — «Нд», далі — «9 груд». */
export function noteDate(
  iso: string | null,
  locale: Locale,
  t: TFunction,
  now: number = Date.now(),
  tz: string = deviceTimeZone(),
): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const day = localDateOf(ms, tz);
  const diff = daysBetween(day, localDateOf(now, tz));
  if (diff <= 0) return clockIn(ms, locale, tz);
  if (diff === 1) return t("date.yesterday");
  if (diff < 7) return weekdayShort(day, locale);
  return dayMonth(day, locale);
}

/** «змінено сьогодні, 11:42» — рядок метаданих нотатки. */
export function changedLabel(
  iso: string | null,
  locale: Locale,
  t: TFunction,
  now: number = Date.now(),
  tz: string = deviceTimeZone(),
): string {
  if (!iso) return t("notes.changedUnknown");
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return t("notes.changedUnknown");
  const day = localDateOf(ms, tz);
  const diff = daysBetween(day, localDateOf(now, tz));
  const time = clockIn(ms, locale, tz);
  const when =
    diff <= 0
      ? `${t("date.today").toLocaleLowerCase()}, ${time}`
      : diff === 1
        ? `${t("date.yesterday").toLocaleLowerCase()}, ${time}`
        : `${dayMonth(day, locale)}, ${time}`;
  return t("notes.changed", { when });
}

/** Розмір файлу: «812 Б», «1,2 КБ». */
export function sizeLabel(bytes: number, locale: Locale, t: TFunction): string {
  if (bytes < 1024) return t("notes.bytes", { n: bytes });
  const kb = bytes / 1024;
  const n = new Intl.NumberFormat(locale === "uk" ? "uk-UA" : "en-GB", {
    maximumFractionDigits: kb < 10 ? 1 : 0,
  }).format(kb);
  return t("notes.kb", { n });
}

/** Шлях теки → сегменти для хлібних крихт: `A/B` → [{A, "A"}, {B, "A/B"}]. */
export function crumbsOf(folder: string): Array<{ name: string; path: string }> {
  if (!folder) return [];
  const parts = folder.split("/");
  return parts.map((name, i) => ({ name, path: parts.slice(0, i + 1).join("/") }));
}

/** Тека нотатки: `A/B/Note.md` → `A/B`. */
export const folderOf = (path: string) => {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
};

/** Назва нотатки з шляху: `A/Назва.md` → `Назва`. */
export const titleOfPath = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/i, "");

/** Знайти вузол теки в дереві. */
export function findFolder(root: FolderNode, path: string): FolderNode | null {
  if (root.path === path) return root;
  for (const c of root.children) {
    if (path === c.path || path.startsWith(`${c.path}/`)) return findFolder(c, path);
  }
  return null;
}

/** Плаский список тек дерева (без кореня) з глибиною — для вибору теки. */
export function flattenFolders(root: FolderNode): Array<{ node: FolderNode; depth: number }> {
  const out: Array<{ node: FolderNode; depth: number }> = [];
  const walk = (n: FolderNode, depth: number) => {
    for (const c of n.children) {
      out.push({ node: c, depth });
      walk(c, depth + 1);
    }
  };
  walk(root, 0);
  return out;
}

const RECENT_KEY = "workspace.notes.recentSearches";
const RECENT_MAX = 8;

/** Нещодавні пошуки (лише на цьому пристрої, localStorage): нові — першими, без повторів. */
export function pushRecent(list: readonly string[], query: string, max = RECENT_MAX): string[] {
  const q = query.trim();
  if (!q) return [...list];
  return [q, ...list.filter((x) => x.toLocaleLowerCase() !== q.toLocaleLowerCase())].slice(0, max);
}

export function loadRecentSearches(storage: Pick<Storage, "getItem"> | undefined): string[] {
  try {
    const v: unknown = JSON.parse(storage?.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    // Зіпсований запис — починаємо з порожнього списку.
    return [];
  }
}

export function saveRecentSearches(
  storage: Pick<Storage, "setItem" | "removeItem"> | undefined,
  list: readonly string[],
): void {
  try {
    if (list.length) storage?.setItem(RECENT_KEY, JSON.stringify(list));
    else storage?.removeItem(RECENT_KEY);
  } catch (e) {
    console.warn("workspace: could not save recent searches", e);
  }
}

/** Розбити рядок на частини з виділеними діапазонами `[start, end)` (збіги пошуку). */
export function highlightParts(
  text: string,
  ranges: ReadonlyArray<readonly [number, number]>,
): Array<{ text: string; hit: boolean }> {
  const sorted = [...ranges]
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0])
    .reduce<Array<[number, number]>>((acc, [s, e]) => {
      const last = acc[acc.length - 1];
      if (last && s <= last[1]) last[1] = Math.max(last[1], e);
      else acc.push([s, e]);
      return acc;
    }, []);
  const out: Array<{ text: string; hit: boolean }> = [];
  let pos = 0;
  for (const [s, e] of sorted) {
    const a = Math.max(pos, Math.min(s, text.length));
    const b = Math.min(e, text.length);
    if (a > pos) out.push({ text: text.slice(pos, a), hit: false });
    if (b > a) out.push({ text: text.slice(a, b), hit: true });
    pos = Math.max(pos, b);
  }
  if (pos < text.length) out.push({ text: text.slice(pos), hit: false });
  return out;
}

/** Цілі `[[…]]` для порівняння з посиланнями нотатки: без регістру, без `.md`. */
export const linkKey = (target: string) => target.trim().replace(/\.md$/i, "").toLocaleLowerCase();

/** Інлайн-розмітка, яку прибираємо з прев'ю й уривків (`**`, `__`, `~~`, `` ` ``). */
const INLINE_MARK = /\*\*|__|~~|`/g;
/** Маркери початку рядка: список, чекбокс, цитата, заголовок. */
const LEAD_MARK = /^\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|>\s*|#{1,6}\s+)/;

/**
 * Прибрати markdown-маркери з уривка, зсунувши діапазони збігів. `[[посилання]]` лишаються
 * (їх видно в макеті), `[текст](url)` → `текст`.
 */
export function plainSnippet(
  text: string,
  ranges: ReadonlyArray<readonly [number, number]> = [],
): { text: string; ranges: Array<[number, number]> } {
  const drop = new Array<boolean>(text.length).fill(false);
  const lead = LEAD_MARK.exec(text);
  if (lead) for (let i = 0; i < lead[0].length; i++) drop[i] = true;
  for (const m of text.matchAll(INLINE_MARK)) {
    for (let i = 0; i < m[0].length; i++) drop[(m.index ?? 0) + i] = true;
  }
  for (const m of text.matchAll(/(?<!!)\[([^\]\n[]+)\]\(([^)\s]+)\)/g)) {
    const at = m.index ?? 0;
    drop[at] = true;
    const close = at + 1 + (m[1]?.length ?? 0);
    for (let i = close; i < at + m[0].length; i++) drop[i] = true;
  }
  const map: number[] = [];
  let out = "";
  for (let i = 0; i < text.length; i++) {
    map.push(out.length);
    if (!drop[i]) out += text[i];
  }
  map.push(out.length);
  const shifted = ranges
    .map(([s, e]): [number, number] => [map[s] ?? out.length, map[e] ?? out.length])
    .filter(([s, e]) => e > s);
  return { text: out, ranges: shifted };
}

/** Прев'ю / контекст без markdown-маркерів. */
export const plainText = (text: string) => plainSnippet(text).text;
