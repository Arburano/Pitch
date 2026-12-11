import type { ItemEntry } from "@study/vault";

/** Вбудовані списки екрана «Теми» і списки окремих тем. */
export type ListId = "bookmarks" | "all" | "none" | `topic:${string}`;

export function listEntries(entries: ItemEntry[], list: ListId): ItemEntry[] {
  if (list === "all") return entries;
  if (list === "bookmarks") return entries.filter((e) => e.item.pinned);
  if (list === "none") return entries.filter((e) => e.item.projectIds.length === 0);
  const id = list.slice("topic:".length);
  return entries.filter((e) => e.item.projectIds.includes(id));
}

/** Кількість записів за останні [days] днів, від найстарішого дня до сьогодні. */
export function activity(entries: ItemEntry[], now: Date, days = 14): number[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  const counts = new Array<number>(days).fill(0);
  for (const e of entries) {
    const c = e.item.createdAt;
    const day = new Date(c.getFullYear(), c.getMonth(), c.getDate());
    const i = Math.round((day.getTime() - start.getTime()) / 86_400_000);
    if (i >= 0 && i < days) counts[i] = (counts[i] ?? 0) + 1;
  }
  return counts;
}

/** «Знайти»: усі слова запиту є в назві, тексті, нотатці, посиланні чи назвах файлів. */
export function find(entries: ItemEntry[], query: string): ItemEntry[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return entries.filter((e) => {
    const hay = [
      e.title ?? "",
      e.fullText,
      e.item.userNote ?? "",
      e.item.url ?? "",
      ...e.item.media.map((m) => m.name),
    ]
      .join("\n")
      .toLocaleLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
