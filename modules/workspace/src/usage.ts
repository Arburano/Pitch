import type { AppSessionRow } from "@study/db";
import { addDays, zonedToUtc } from "./dates";

/**
 * Використання застосунків (W8j, docs/workspace/PLAN.md рішення 17): чисті функції над сеансами
 * переднього плану. Прогалина лишається прогалиною — час, якого немає в даних, не додається.
 */

export type AppSession = AppSessionRow;

export const APP_CATEGORIES = ["work", "neutral", "distracting"] as const;
export type AppCategory = (typeof APP_CATEGORIES)[number];

/** Сеанси одного застосунку з меншою паузою — один сеанс (як у плагіні). */
export const MERGE_GAP_MS = 5_000;
/** Коротші сеанси — технічні переходи, не використання (як у плагіні). */
export const MIN_SESSION_MS = 1_000;
/** Інший застосунок після довшої паузи — не перемикання, а нове використання телефона. */
export const SWITCH_GAP_MS = 60_000;

const DEFAULTS: Record<Exclude<AppCategory, "neutral">, readonly string[]> = {
  work: [
    "app.lifeos.workspace",
    "app.study.personal",
    "com.Slack",
    "com.adobe.reader",
    "com.anthropic.claude",
    "com.duolingo",
    "com.github.android",
    "com.google.android.apps.bard",
    "com.google.android.apps.classroom",
    "com.google.android.apps.docs",
    "com.google.android.apps.docs.editors.docs",
    "com.google.android.apps.docs.editors.sheets",
    "com.google.android.apps.docs.editors.slides",
    "com.google.android.apps.tasks",
    "com.google.android.calendar",
    "com.google.android.gm",
    "com.google.android.keep",
    "com.ichi2.anki",
    "com.microsoft.office.excel",
    "com.microsoft.office.officehubrow",
    "com.microsoft.office.onenote",
    "com.microsoft.office.outlook",
    "com.microsoft.office.powerpoint",
    "com.microsoft.office.word",
    "com.microsoft.teams",
    "com.openai.chatgpt",
    "com.todoist",
    "md.obsidian",
    "notion.id",
    "us.zoom.videomeetings",
  ],
  distracting: [
    "app.revanced.android.youtube",
    "com.amazon.avod.thirdpartyclient",
    "com.disney.disneyplus",
    "com.facebook.katana",
    "com.facebook.lite",
    "com.google.android.youtube",
    "com.instagram.android",
    "com.instagram.barcelona",
    "com.netflix.mediaclient",
    "com.ninegag.android.app",
    "com.pinterest",
    "com.reddit.frontpage",
    "com.snapchat.android",
    "com.ss.android.ugc.trill",
    "com.tumblr",
    "com.twitter.android",
    "com.zhiliaoapp.musically",
    "org.schabi.newpipe",
    "tv.twitch.android.app",
  ],
};
/** Видавці, у яких усе — ігри. */
const DISTRACTING_PREFIXES = ["com.king.", "com.supercell."];

const DEFAULT_CATEGORY = new Map<string, AppCategory>(
  (["work", "distracting"] as const).flatMap((c) => DEFAULTS[c].map((pkg) => [pkg, c] as const)),
);

export type CategoryOverrides = Readonly<Record<string, AppCategory>>;

/** Типова категорія; невідомий застосунок (зокрема месенджери й браузери) — `neutral`. */
export function defaultCategory(pkg: string): AppCategory {
  const known = DEFAULT_CATEGORY.get(pkg);
  if (known) return known;
  return DISTRACTING_PREFIXES.some((p) => pkg.startsWith(p)) ? "distracting" : "neutral";
}

/** Категорія застосунку: вибір власника, інакше типова. */
export const categoryOf = (pkg: string, overrides: CategoryOverrides = {}): AppCategory =>
  (Object.hasOwn(overrides, pkg) ? overrides[pkg] : undefined) ?? defaultCategory(pkg);

export interface Span {
  startMs: number;
  endMs: number;
}

export const spanMs = (s: Span) => Math.max(0, s.endMs - s.startMs);
export const minutesOfMs = (ms: number) => Math.round(ms / 60_000);

/** Частина `s` всередині `range` або null. */
export function clipSpan<T extends Span>(s: T, range: Span): T | null {
  const startMs = Math.max(s.startMs, range.startMs);
  const endMs = Math.min(s.endMs, range.endMs);
  return endMs > startMs ? { ...s, startMs, endMs } : null;
}

/** Об'єднання проміжків: відсортовані, без перетинів. */
export function unionSpans(spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].sort((a, b) => a.startMs - b.startMs)) {
    if (s.endMs <= s.startMs) continue;
    const last = out.at(-1);
    if (last && s.startMs <= last.endMs) last.endMs = Math.max(last.endMs, s.endMs);
    else out.push({ startMs: s.startMs, endMs: s.endMs });
  }
  return out;
}

/** Скільки мс `s` припадає на проміжки `union` (результат `unionSpans`). */
export const overlapMs = (s: Span, union: readonly Span[]): number =>
  union.reduce((a, u) => a + spanMs(clipSpan(u, s) ?? { startMs: 0, endMs: 0 }), 0);

/** Сусідні сеанси одного застосунку з паузою < 5 с — один; `sessions` відсортовані. */
function mergeNeighbours(sessions: readonly AppSession[]): AppSession[] {
  const out: AppSession[] = [];
  for (const s of sessions) {
    const last = out.at(-1);
    if (last && last.pkg === s.pkg && s.startMs - last.endMs < MERGE_GAP_MS) {
      last.endMs = Math.max(last.endMs, s.endMs);
      last.label = s.label;
    } else out.push({ ...s });
  }
  return out;
}

/**
 * Впорядкувати сеанси: без битих, за часом, без перетинів (хвилина рахується одному
 * застосунку — тому, що відкрився пізніше), короткі паузи злиті, миттєві переходи відкинуті.
 */
export function normalizeSessions(sessions: readonly AppSession[]): AppSession[] {
  let flat: AppSession[] = [];
  const valid = sessions
    .filter((s) => Number.isFinite(s.startMs) && Number.isFinite(s.endMs) && s.endMs > s.startMs)
    .sort((a, b) => a.startMs - b.startMs || b.endMs - a.endMs || a.pkg.localeCompare(b.pkg));
  for (const s of valid) {
    // Пізніший сеанс вирізає своє з попередніх; решта довгого сеансу після нього лишається.
    if (flat.some((e) => e.endMs > s.startMs)) {
      flat = flat.flatMap((e) =>
        e.endMs <= s.startMs
          ? [e]
          : [
              { ...e, endMs: s.startMs },
              { ...e, startMs: s.endMs },
            ].filter((x) => x.endMs > x.startMs),
      );
    }
    flat.push({ ...s });
  }
  flat.sort((a, b) => a.startMs - b.startMs);
  return mergeNeighbours(mergeNeighbours(flat).filter((s) => spanMs(s) >= MIN_SESSION_MS));
}

/** Межі місцевого дня в мс UTC: 23, 24 або 25 годин залежно від переходу часу. */
export const dayRange = (date: string, timeZone: string): Span => ({
  startMs: zonedToUtc(date, null, timeZone),
  endMs: zonedToUtc(addDays(date, 1), null, timeZone),
});

/** Нормалізовані сеанси, обрізані межами `range`. */
export const sessionsIn = (sessions: readonly AppSession[], range: Span): AppSession[] =>
  normalizeSessions(sessions).flatMap((s) => clipSpan(s, range) ?? []);

export interface AppTotal {
  pkg: string;
  label: string;
  category: AppCategory;
  ms: number;
  minutes: number;
  /** Скільки разів відкривали. */
  sessions: number;
}

/** Час за застосунками, від найдовшого. `sessions` — нормалізовані. */
export function appTotals(
  sessions: readonly AppSession[],
  overrides: CategoryOverrides = {},
): AppTotal[] {
  const by = new Map<string, AppTotal>();
  for (const s of sessions) {
    const t = by.get(s.pkg) ?? {
      pkg: s.pkg,
      label: s.label,
      category: categoryOf(s.pkg, overrides),
      ms: 0,
      minutes: 0,
      sessions: 0,
    };
    t.ms += spanMs(s);
    t.sessions++;
    t.label = s.label;
    by.set(s.pkg, t);
  }
  return [...by.values()]
    .map((t) => ({ ...t, minutes: minutesOfMs(t.ms) }))
    .sort((a, b) => b.ms - a.ms || a.label.localeCompare(b.label, "uk"));
}

/** Перемикання між різними застосунками (пауза до хвилини). `sessions` — нормалізовані. */
export function countSwitches(sessions: readonly AppSession[]): number {
  return sessions.filter((s, i) => {
    const prev = sessions[i - 1];
    return prev && prev.pkg !== s.pkg && s.startMs - prev.endMs <= SWITCH_GAP_MS;
  }).length;
}

/**
 * Чи збирались дані за проміжок: `none` — ні, `partial` — частково (доступ увімкнено посеред
 * дня або система вже забула події), `full` — так (0 хв справді означає «не користувався»).
 */
export type UsageState = "none" | "partial" | "full";

/** Різниця в кілька хвилин між імпортом і звітом — ще не «частково». */
const COVERAGE_SLACK_MS = 5 * 60_000;

export function usageState(
  covered: readonly Span[],
  range: Span,
  nowMs: number,
  hasSessions: boolean,
): UsageState {
  const elapsed = { startMs: range.startMs, endMs: Math.min(range.endMs, nowMs) };
  const known = overlapMs(elapsed, unionSpans(covered));
  if (known <= 0) return hasSessions ? "partial" : "none";
  return spanMs(elapsed) - known <= COVERAGE_SLACK_MS ? "full" : "partial";
}
