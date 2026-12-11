import type { ItemEntry, MediaFile } from "@study/vault";

export interface DaySection {
  /** Локальна дата `YYYY-MM-DD`. */
  key: string;
  label: string;
  date: string;
  entries: ItemEntry[];
}

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const capitalize = (s: string) => (s === "" ? s : s[0]?.toUpperCase() + s.slice(1));

/** Підпис секції стрічки: «Сьогодні», «Вчора», інакше день тижня (як `dayLabel` у Flutter). */
export function dayLabel(
  day: Date,
  now: Date,
  locale: string,
  words: { today: string; yesterday: string },
): string {
  const diff = Math.round((startOfDay(now).getTime() - startOfDay(day).getTime()) / 86_400_000);
  if (diff === 0) return words.today;
  if (diff === 1) return words.yesterday;
  return capitalize(new Intl.DateTimeFormat(locale, { weekday: "long" }).format(day));
}

/** «11 Dec» / «11 груд.», для іншого року — з роком (як `d MMM` у Flutter-версії). */
export function dateLabel(day: Date, now: Date, locale: string): string {
  const month = new Intl.DateTimeFormat(locale, { month: "short" }).format(day);
  const base = `${day.getDate()} ${month}`;
  return day.getFullYear() === now.getFullYear() ? base : `${base} ${day.getFullYear()}`;
}

export function timeLabel(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Закріплені — нагорі окремо не виносимо: стрічка суто за днями, найновіші першими. */
export function groupByDay(
  entries: ItemEntry[],
  now: Date,
  locale: string,
  words: { today: string; yesterday: string },
): DaySection[] {
  const sections: DaySection[] = [];
  for (const e of entries) {
    const created = e.item.createdAt;
    const key = dayKey(created);
    let section = sections[sections.length - 1];
    if (section?.key !== key) {
      section = {
        key,
        label: dayLabel(created, now, locale, words),
        date: dateLabel(created, now, locale),
        entries: [],
      };
      sections.push(section);
    }
    section.entries.push(e);
  }
  return sections;
}

export function hostOf(url: string | undefined): string | null {
  if (!url || !URL.canParse(url)) return null;
  return new URL(url).hostname.replace(/^www\./, "");
}

/** Мініатюра рядка: прев'ю (`role: thumbnail`), інакше перше фото. */
export function thumbnailOf(entry: ItemEntry): MediaFile | undefined {
  const media = entry.item.media;
  return media.find((m) => m.role === "thumbnail") ?? media.find((m) => m.isImage);
}
