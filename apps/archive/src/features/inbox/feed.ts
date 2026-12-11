import type { ItemEntry } from "@study/vault";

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

/** «6 груд.» або «6 груд. 2025 р.» для іншого року. */
export function dateLabel(day: Date, now: Date, locale: string): string {
  const sameYear = day.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(day);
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

/** Material Symbols за типом запису. */
export function kindIcon(kind: string): string {
  return (
    {
      video: "smart_display",
      image: "image",
      audio: "graphic_eq",
      post: "forum",
      article: "article",
      link: "link",
      answer: "smart_toy",
      file: "description",
      note: "sticky_note_2",
    }[kind] ?? "notes"
  );
}
