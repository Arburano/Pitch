import type { TimeEntry } from "./context";
import { wallOf, zonedToUtc } from "./dates";
import type { PlanBlock, PlanItem } from "./planner";
import { clippedMs } from "./timer";
import {
  type AppCategory,
  type AppSession,
  type AppTotal,
  appTotals,
  type CategoryOverrides,
  categoryOf,
  clipSpan,
  countSwitches,
  dayRange,
  minutesOfMs,
  overlapMs,
  type Span,
  sessionsIn,
  spanMs,
  type UsageState,
  unionSpans,
} from "./usage";

/**
 * Звіт дня за годинами (W8j): записи таймера, виконані задачі, пункти плану й застосунки на
 * одній шкалі часу. Чиста функція. Нічого не вигадує: година без даних — порожній рядок,
 * а час без таймера й застосунків рахується як `untracked`.
 */

/** Скільки застосунків у `totals.topApps`. */
export const TOP_APPS = 5;
/** Тривалість виконаного пункту з точним часом, але без оцінки (як у планувальнику). */
const DEFAULT_PLAN_MIN = 30;

export interface ReportTask {
  id: string;
  title: string;
  projectId: string | null;
  status: "todo" | "doing" | "done" | "cancelled";
  dueLocalDate: string | null;
  planDate: string | null;
  planTime: string | null;
  estimateMin: number | null;
  completedAt: number | null;
}

export interface DayReportInput {
  date: string;
  timeZone: string;
  nowMs: number;
  entries: readonly TimeEntry[];
  /** Не видалені задачі. */
  tasks: readonly ReportTask[];
  projects?: readonly { id: string; name: string }[];
  /** Пункти знімка `ws_day_plan`. */
  planItems: readonly Pick<PlanItem, "taskId" | "startAt" | "endAt" | "part">[];
  /** Задачі, прибрані з дня (`skip_json`). */
  skip?: readonly string[];
  /** Блоки дня, а для сну — ще й попереднього (сон через північ). */
  blocks: readonly Pick<PlanBlock, "kind" | "startAt" | "endAt">[];
  usage: {
    state: UsageState;
    sessions: readonly AppSession[];
    overrides?: CategoryOverrides;
  };
}

/** `done` — виконано до кінця цього дня, `missed` — час минув, `upcoming` — ще попереду. */
export type PlanStatus = "done" | "missed" | "upcoming";

interface Timed {
  /** UTC ISO. */
  startAt: string;
  endAt: string;
}

export type TimelineItem =
  | (Timed & {
      kind: "timer";
      entryId: string;
      taskId: string | null;
      /** Задача, інакше нотатка запису; null — ні того, ні іншого (або задачу видалено). */
      title: string | null;
      projectId: string | null;
      projectName: string | null;
      /** Активний час без пауз. */
      minutes: number;
      running: boolean;
    })
  | (Timed & {
      kind: "app";
      pkg: string;
      label: string;
      category: AppCategory;
      minutes: number;
    })
  | (Timed & {
      kind: "plan";
      taskId: string;
      title: string;
      projectId: string | null;
      status: PlanStatus;
      part?: { n: number; of: number };
    })
  /** Подія, а не проміжок: `endAt` = `startAt`. */
  | (Timed & { kind: "done"; taskId: string; title: string; projectId: string | null });

export interface HourRow extends Timed {
  /** Місцевий час початку, `HH:MM`. У день переходу часу година може повторитись або зникнути. */
  hour: string;
  focusMinutes: number;
  appMinutes: number;
  distractingMinutes: number;
  /** Таймер за задачами в цю годину. */
  focus: { taskId: string | null; title: string | null; ms: number; minutes: number }[];
  apps: AppTotal[];
  done: { taskId: string; title: string; at: string }[];
  /** Пункти плану, що перетинають годину. */
  planned: { taskId: string; title: string; status: PlanStatus }[];
}

export interface DayReportTotals {
  /** Таймер без пауз — те саме число, що `ws.review.summary { period: "day" }`. */
  focusMinutes: number;
  /** null — використання застосунків за цей день не збиралось. */
  appMinutes: number | null;
  distractingMinutes: number | null;
  /** Відволікальні застосунки всередині блоків `work` і `focus`. */
  distractingInBlocksMinutes: number | null;
  switches: number | null;
  topApps: AppTotal[];
  /** Задачі плану дня і скільки з них виконано цього дня. */
  planned: number;
  plannedDone: number;
  /** Усі виконані цього дня. */
  done: number;
  /** Минулий час дня без блоків сну, хвилини. */
  awakeMinutes: number;
  /** Його частина без таймера й застосунків. */
  untrackedMinutes: number;
}

export interface DayReport {
  date: string;
  timeZone: string;
  usage: UsageState;
  totals: DayReportTotals;
  hours: HourRow[];
  timeline: TimelineItem[];
}

const iso = (ms: number) => new Date(ms).toISOString();

/** Місцеві години дня: 23 / 24 / 25 рядків; межі — цілі години за місцевим годинником. */
export function hourSpans(date: string, timeZone: string): (Span & { hour: string })[] {
  const day = dayRange(date, timeZone);
  const out: (Span & { hour: string })[] = [];
  for (let ms = day.startMs; ms < day.endMs; ) {
    const hour = wallOf(ms, timeZone).time;
    const endMs = Math.min(day.endMs, ms + (60 - Number(hour.slice(3))) * 60_000);
    out.push({ hour, startMs: ms, endMs });
    ms = endMs;
  }
  return out;
}

const parseSpan = (x: { startAt: string; endAt: string }): Span => ({
  startMs: Date.parse(x.startAt),
  endMs: Date.parse(x.endAt),
});

/** Відняти `cuts` від `base` (обидва — результат `unionSpans`). */
function subtractSpans(base: readonly Span[], cuts: readonly Span[]): Span[] {
  return cuts.reduce<Span[]>(
    (rest, c) =>
      rest.flatMap((b) =>
        [
          { startMs: b.startMs, endMs: Math.min(b.endMs, c.startMs) },
          { startMs: Math.max(b.startMs, c.endMs), endMs: b.endMs },
        ].filter((x) => x.endMs > x.startMs),
      ),
    [...base],
  );
}

export function buildDayReport(input: DayReportInput): DayReport {
  const { date, timeZone, nowMs } = input;
  const day = dayRange(date, timeZone);
  const elapsed: Span = {
    startMs: day.startMs,
    endMs: Math.max(day.startMs, Math.min(day.endMs, nowMs)),
  };
  const tasks = new Map(input.tasks.map((t) => [t.id, t]));
  const projects = new Map((input.projects ?? []).map((p) => [p.id, p.name]));
  const overrides = input.usage.overrides ?? {};
  const sessions = sessionsIn(input.usage.sessions, elapsed);

  // ── Таймер ──
  const timers = input.entries.flatMap((entry) => {
    const span = clipSpan(
      {
        startMs: Date.parse(entry.startedAt),
        endMs: entry.endedAt === null ? nowMs : Date.parse(entry.endedAt),
      },
      day,
    );
    if (!span) return [];
    const title = (entry.taskId ? tasks.get(entry.taskId)?.title : undefined) ?? entry.note;
    return [{ entry, title, ...span, activeMs: clippedMs(entry, day.startMs, day.endMs, nowMs) }];
  });

  // ── План: знімок дня + задачі з цим днем у полях (виконані зі знімка вже зникли) ──
  const doneInDay = (t: ReportTask) =>
    t.status === "done" &&
    t.completedAt !== null &&
    t.completedAt >= day.startMs &&
    t.completedAt < day.endMs;
  const doneByEnd = (t: ReportTask) =>
    t.status === "done" && (t.completedAt === null || t.completedAt < day.endMs);
  const skipped = new Set(input.skip ?? []);
  // Прибрана з дня, скасована або перенесена на інший день — вже не план цього дня.
  const inPlan = (t: ReportTask) =>
    t.status !== "cancelled" && !skipped.has(t.id) && (t.planDate === null || t.planDate === date);
  const planned = new Map<string, ReportTask>();
  const plan: Extract<TimelineItem, { kind: "plan" }>[] = [];
  const addPlan = (t: ReportTask, span: Span, part?: { n: number; of: number }) => {
    const status = doneByEnd(t) ? "done" : span.endMs <= nowMs ? "missed" : "upcoming";
    plan.push({
      kind: "plan",
      startAt: iso(span.startMs),
      endAt: iso(span.endMs),
      taskId: t.id,
      title: t.title,
      projectId: t.projectId,
      status,
      ...(part ? { part } : {}),
    });
  };
  for (const item of input.planItems) {
    const t = tasks.get(item.taskId);
    const span = clipSpan(parseSpan(item), day);
    if (!t || !span || !inPlan(t)) continue;
    planned.set(t.id, t);
    addPlan(t, span, item.part);
  }
  for (const t of input.tasks) {
    if (planned.has(t.id) || !inPlan(t)) continue;
    if (t.planDate !== date && t.dueLocalDate !== date) continue;
    // Виконана раніше за цей день — не робота цього дня.
    if (doneByEnd(t) && !doneInDay(t)) continue;
    planned.set(t.id, t);
    if (t.planDate === date && t.planTime) {
      const startMs = zonedToUtc(date, t.planTime, timeZone);
      const endMs = startMs + (t.estimateMin ?? DEFAULT_PLAN_MIN) * 60_000;
      const span = clipSpan({ startMs, endMs }, day);
      if (span) addPlan(t, span);
    }
  }
  const done = input.tasks
    .filter(doneInDay)
    .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0));

  // ── Рядки годин ──
  const hours = hourSpans(date, timeZone).map((h): HourRow => {
    const focus = new Map<string, HourRow["focus"][number]>();
    let focusMs = 0;
    for (const t of timers) {
      const ms = clippedMs(t.entry, h.startMs, h.endMs, nowMs);
      if (ms <= 0) continue;
      focusMs += ms;
      const key = t.entry.taskId ?? `\n${t.title ?? ""}`;
      const row = focus.get(key) ?? { taskId: t.entry.taskId, title: t.title, ms: 0, minutes: 0 };
      row.ms += ms;
      focus.set(key, row);
    }
    const inHour = sessions.flatMap((s) => clipSpan(s, h) ?? []);
    const apps = appTotals(inHour, overrides);
    return {
      hour: h.hour,
      startAt: iso(h.startMs),
      endAt: iso(h.endMs),
      focusMinutes: minutesOfMs(focusMs),
      appMinutes: minutesOfMs(apps.reduce((a, x) => a + x.ms, 0)),
      distractingMinutes: minutesOfMs(
        apps.reduce((a, x) => a + (x.category === "distracting" ? x.ms : 0), 0),
      ),
      focus: [...focus.values()]
        .map((f) => ({ ...f, ms: Math.round(f.ms), minutes: minutesOfMs(f.ms) }))
        .sort((a, b) => b.ms - a.ms),
      apps,
      done: done
        .filter((t) => (t.completedAt ?? 0) >= h.startMs && (t.completedAt ?? 0) < h.endMs)
        .map((t) => ({ taskId: t.id, title: t.title, at: iso(t.completedAt as number) })),
      planned: plan
        .filter((p) => clipSpan(parseSpan(p), h))
        .map((p) => ({ taskId: p.taskId, title: p.title, status: p.status })),
    };
  });

  // ── Шкала часу ──
  const order: Record<TimelineItem["kind"], number> = { plan: 0, timer: 1, app: 2, done: 3 };
  const timeline: TimelineItem[] = [
    ...plan,
    ...timers.map(
      (t): TimelineItem => ({
        kind: "timer",
        startAt: iso(t.startMs),
        endAt: iso(t.endMs),
        entryId: t.entry.id,
        taskId: t.entry.taskId,
        title: t.title,
        projectId: t.entry.projectId,
        projectName: t.entry.projectId ? (projects.get(t.entry.projectId) ?? null) : null,
        minutes: minutesOfMs(t.activeMs),
        running: t.entry.endedAt === null,
      }),
    ),
    ...sessions.map(
      (s): TimelineItem => ({
        kind: "app",
        startAt: iso(s.startMs),
        endAt: iso(s.endMs),
        pkg: s.pkg,
        label: s.label,
        category: categoryOf(s.pkg, overrides),
        minutes: minutesOfMs(spanMs(s)),
      }),
    ),
    ...done.map((t): TimelineItem => {
      const at = iso(t.completedAt as number);
      return {
        kind: "done",
        startAt: at,
        endAt: at,
        taskId: t.id,
        title: t.title,
        projectId: t.projectId,
      };
    }),
  ].sort((a, b) => a.startAt.localeCompare(b.startAt) || order[a.kind] - order[b.kind]);

  // ── Підсумки ──
  const blockSpans = (kinds: readonly PlanBlock["kind"][]) =>
    unionSpans(input.blocks.filter((b) => kinds.includes(b.kind)).map(parseSpan));
  const awake = subtractSpans(unionSpans([elapsed]), blockSpans(["sleep"]));
  const sum = (spans: readonly Span[]) => spans.reduce((a, s) => a + spanMs(s), 0);
  // Де саме в записі була пауза — невідомо, тож увесь його проміжок вважається відстеженим.
  const untracked = subtractSpans(awake, unionSpans([...timers, ...sessions]));
  const apps = appTotals(sessions, overrides);
  const distracting = sessions.filter((s) => categoryOf(s.pkg, overrides) === "distracting");
  const work = blockSpans(["work", "focus"]);
  const known = input.usage.state !== "none";
  return {
    date,
    timeZone,
    usage: input.usage.state,
    totals: {
      focusMinutes: minutesOfMs(timers.reduce((a, t) => a + t.activeMs, 0)),
      appMinutes: known ? minutesOfMs(sum(sessions)) : null,
      distractingMinutes: known ? minutesOfMs(sum(distracting)) : null,
      distractingInBlocksMinutes: known
        ? minutesOfMs(distracting.reduce((a, s) => a + overlapMs(s, work), 0))
        : null,
      switches: known ? countSwitches(sessions) : null,
      topApps: apps.slice(0, TOP_APPS),
      planned: planned.size,
      plannedDone: [...planned.values()].filter(doneInDay).length,
      done: done.length,
      awakeMinutes: minutesOfMs(sum(awake)),
      untrackedMinutes: minutesOfMs(sum(untracked)),
    },
    hours,
    timeline,
  };
}
