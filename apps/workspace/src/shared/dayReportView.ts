import type { AppCategory, DayReport, HourRow, TimelineItem } from "@study/workspace-module";

/**
 * «Звіт дня» → рядки екрана (чиста функція): година з двома доріжками (задачі, застосунки) або
 * згорнута прогалина. Прогалина лишається прогалиною: нічого не додається.
 */

type Item<K extends TimelineItem["kind"]> = Extract<TimelineItem, { kind: K }>;

export interface Span {
  startMs: number;
  endMs: number;
}

/** Задача чи застосунок у межах години: один сеанс — точний час, кілька — їхня кількість. */
export interface LaneEntry {
  key: string;
  title: string | null;
  ms: number;
  spans: Span[];
}

export interface TaskEntry extends LaneEntry {
  taskId: string | null;
  running: boolean;
}

export interface AppEntry extends LaneEntry {
  title: string;
  category: AppCategory;
}

/** Відрізок смуги години, у частках 0…1. */
export interface Segment {
  from: number;
  to: number;
  category: AppCategory | null;
}

export interface HourView extends Span {
  kind: "hour";
  key: string;
  hour: string;
  /** Друга така сама година (перехід на зимовий час). */
  repeat: boolean;
  tasks: TaskEntry[];
  apps: AppEntry[];
  done: { taskId: string; title: string; atMs: number }[];
  /** Пункти плану, що починаються цієї години й не виконані. */
  plan: Item<"plan">[];
  taskSegments: Segment[];
  appSegments: Segment[];
}

export interface GapView extends Span {
  kind: "gap";
  key: string;
}

export type ReportRow = HourView | GapView;

const spanOf = (x: { startAt: string; endAt: string }): Span => ({
  startMs: Date.parse(x.startAt),
  endMs: Date.parse(x.endAt),
});

const clip = (s: Span, h: Span): Span | null => {
  const startMs = Math.max(s.startMs, h.startMs);
  const endMs = Math.min(s.endMs, h.endMs);
  return endMs > startMs ? { startMs, endMs } : null;
};

const only = <K extends TimelineItem["kind"]>(items: readonly TimelineItem[], kind: K) =>
  items.filter((x): x is Item<K> => x.kind === kind);

function hourView(r: DayReport, h: HourRow, repeat: boolean): HourView {
  const range = spanOf(h);
  const inHour = <T extends TimelineItem>(items: readonly T[]) =>
    items.flatMap((item) => {
      const span = clip(spanOf(item), range);
      return span ? [{ item, span }] : [];
    });
  const timers = inHour(only(r.timeline, "timer"));
  const apps = inHour(only(r.timeline, "app"));
  const doneIds = new Set(only(r.timeline, "done").map((d) => d.taskId));
  const segment = (span: Span, category: AppCategory | null): Segment => {
    const total = range.endMs - range.startMs;
    return {
      from: (span.startMs - range.startMs) / total,
      to: (span.endMs - range.startMs) / total,
      category,
    };
  };
  return {
    kind: "hour",
    key: h.startAt,
    ...range,
    hour: h.hour,
    repeat,
    tasks: h.focus.map((f): TaskEntry => {
      const own = timers.filter(
        (x) => x.item.taskId === f.taskId && (f.taskId !== null || x.item.title === f.title),
      );
      return {
        key: f.taskId ?? `note:${f.title ?? ""}`,
        taskId: f.taskId,
        title: f.title,
        ms: f.ms,
        spans: own.map((x) => x.span),
        running: own.some((x) => x.item.running),
      };
    }),
    apps: h.apps.map((a) => ({
      key: a.pkg,
      title: a.label,
      category: a.category,
      ms: a.ms,
      spans: apps.filter((x) => x.item.pkg === a.pkg).map((x) => x.span),
    })),
    done: h.done.map((d) => ({ taskId: d.taskId, title: d.title, atMs: Date.parse(d.at) })),
    plan: only(r.timeline, "plan").filter((p) => {
      const at = Date.parse(p.startAt);
      return (
        p.status !== "done" && !doneIds.has(p.taskId) && at >= range.startMs && at < range.endMs
      );
    }),
    taskSegments: timers.map((x) => segment(x.span, null)),
    appSegments: apps.map((x) => segment(x.span, x.item.category)),
  };
}

/** Рядки дня; після `nowMs` лишаються тільки години, у яких щось заплановано. */
export function reportRows(r: DayReport, nowMs: number): ReportRow[] {
  const out: ReportRow[] = [];
  const seen = new Set<string>();
  for (const h of r.hours) {
    const view = hourView(r, h, seen.has(h.hour));
    seen.add(h.hour);
    if (view.tasks.length || view.apps.length || view.done.length || view.plan.length) {
      out.push(view);
      continue;
    }
    if (view.startMs >= nowMs) continue;
    const endMs = Math.min(view.endMs, nowMs);
    const last = out.at(-1);
    if (last?.kind === "gap") last.endMs = endMs;
    else out.push({ kind: "gap", key: h.startAt, startMs: view.startMs, endMs });
  }
  return out;
}

/** Точні сеанси дня, що перетинають `range` (година), за часом початку. */
export const sessionsIn = (r: DayReport, range: Span): TimelineItem[] =>
  r.timeline.filter((x) => {
    const s = spanOf(x);
    return x.kind === "done"
      ? s.startMs >= range.startMs && s.startMs < range.endMs
      : clip(s, range) !== null;
  });

/** Сеанси одного застосунку за день. */
export const appSessions = (r: DayReport, pkg: string): Item<"app">[] =>
  only(r.timeline, "app").filter((x) => x.pkg === pkg);

/** Чи за день немає нічого (ні задач, ні застосунків, ні плану). */
export const isEmptyDay = (r: DayReport): boolean =>
  r.timeline.length === 0 && r.totals.planned === 0;
