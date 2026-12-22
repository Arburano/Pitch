import { cn, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import { addDays, type DayReport, wallOf } from "@study/workspace-module";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { go } from "../../app/route";
import { type TFunction, useI18n } from "../../i18n";
import type { FocusClose } from "../../platform/focus";
import { useCommand, useWorkspace } from "../../shared/data";
import {
  type AppEntry,
  type HourView,
  isEmptyDay,
  type LaneEntry,
  reportRows,
  type Segment,
  type Span,
  type TaskEntry,
} from "../../shared/dayReportView";
import { PlanWindowStats, useFocusStats } from "../../shared/focusUi";
import { dateFieldLabel, longDate, todayLocal } from "../../shared/format";
import { formatDuration, formatMinutes } from "../../shared/timer";
import { ActionButton, Empty, ErrorCard, useTaskActions } from "../../shared/ui";
import { CategoryMark, UsageAccess, useUsageState } from "../../shared/usageUi";
import { DayReportSheet, type DetailTarget } from "./DayReportSheet";
import { ReviewSwitch } from "./ReviewSwitch";

/** Сьогоднішній звіт перечитується, поки відкритий (таймер іде). */
const REFRESH_MS = 60_000;
/** Рядків доріжки на годину; решта — у шторці години. */
const LANE_MAX = 3;

/**
 * «Звіт дня» (SCREENS §17, W8j): підсумки, день за годинами — задачі поруч із застосунками — і
 * найпомітніші застосунки. Читає `ws.day.report` як власник; моделі агента ці дані не передаються.
 */
export function DayReportScreen({ date: chosen }: { date?: string }) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const { usage } = useWorkspace();
  const state = useUsageState();
  const today = todayLocal();
  const date = chosen && chosen < today ? chosen : today;
  const q = useCommand<DayReport>("ws.day.report", { date });
  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const stats = useFocusStats(date, q.data);
  const { retry } = q;

  useEffect(() => {
    void usage.sync();
  }, [usage]);
  // Після кожного імпорту — перечитати звіт.
  useEffect(() => {
    if (state.imports > 0) retry();
  }, [state.imports, retry]);
  useEffect(() => {
    if (date !== today) return;
    const id = setInterval(retry, REFRESH_MS);
    return () => clearInterval(id);
  }, [date, today, retry]);

  const expanded = layout === "expanded";
  const r = q.data;
  const nav = <DayNav date={date} today={today} />;
  let body: ReactNode;
  if (q.status === "error") {
    body = <ErrorCard title={t("dayrep.error")} message={q.message} onRetry={q.retry} />;
  } else if (!r) {
    body = (
      <section className="flex flex-col gap-3" aria-busy aria-label={t("dayrep.loading")}>
        <Skeleton className="h-28 rounded-2xl" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20 rounded-2xl" />
        ))}
      </section>
    );
  } else {
    const withApps = r.usage !== "none" || state.access === "granted";
    const notice = <UsageNotice r={r} />;
    const totals = <Totals r={r} />;
    const hours = isEmptyDay(r) ? (
      <Empty icon="view_timeline" title={t("dayrep.empty")} text={t("dayrep.emptyText")} />
    ) : (
      <Hours r={r} withApps={withApps} closes={stats.closes} onOpen={setDetail} />
    );
    const top = withApps && <TopApps r={r} onOpen={setDetail} />;
    const blocked = <PlanWindowStats stats={stats} timeZone={r.timeZone} />;
    if (expanded) {
      body = (
        <div className="flex flex-col gap-5">
          {totals}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.5fr)] items-start gap-5">
            {hours}
            <div className="flex flex-col gap-4">
              {notice}
              {top}
              {blocked}
            </div>
          </div>
        </div>
      );
    } else if (layout === "compact-landscape" || layout === "medium") {
      body = (
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-4 pb-6">
          <div className="flex flex-col gap-4">
            {notice}
            {totals}
            {top}
            {blocked}
          </div>
          {hours}
        </div>
      );
    } else {
      body = (
        <div className="flex flex-col gap-4 pb-6">
          {notice}
          {totals}
          {hours}
          {top}
          {blocked}
        </div>
      );
    }
  }

  return (
    <>
      <ScreenShell
        header={{
          title: t("review.title"),
          large: true,
          meta: (
            <span className="t-label font-normal tracking-normal text-on-surface-variant normal-case">
              {longDate(date, locale)}
            </span>
          ),
          actions: expanded ? (
            <>
              {nav}
              <ReviewSwitch value="day" />
            </>
          ) : undefined,
        }}
        primary={
          <div className="flex flex-col gap-4">
            {!expanded && (
              <div
                className={cn(
                  "flex gap-3",
                  layout === "compact" ? "flex-col" : "items-center justify-between",
                )}
              >
                <ReviewSwitch value="day" block={layout === "compact"} />
                {nav}
              </div>
            )}
            {body}
          </div>
        }
      />
      <DayReportSheet report={r ?? null} target={detail} onClose={() => setDetail(null)} />
    </>
  );
}

function DayNav({ date, today }: { date: string; today: string }) {
  const { t, locale } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const open = (d: string) =>
    go(d >= today ? { tab: "review", view: "day" } : { tab: "review", view: "day", date: d });
  const pick = () => {
    const el = input.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      // Старий WebView без showPicker: календар відкриває фокус.
      el.focus();
    }
  };
  return (
    <div className="flex items-center gap-1">
      <IconButton
        icon="chevron_left"
        label={t("dayrep.prev")}
        onClick={() => open(addDays(date, -1))}
      />
      <div className="relative min-w-0 flex-1">
        <button
          type="button"
          onClick={pick}
          aria-label={`${t("dayrep.pick")}: ${longDate(date, locale)}`}
          className="t-label flex h-10 w-full items-center justify-center gap-2 rounded-full bg-surface px-4 whitespace-nowrap transition-state hover:bg-surface-high touch:h-11"
        >
          <Icon name="calendar_month" size={18} className="text-on-surface-muted" />
          {dateFieldLabel(date, today, locale, t)}
        </button>
        <input
          ref={input}
          type="date"
          aria-label={t("dayrep.pick")}
          value={date}
          max={today}
          onChange={(e) => e.target.value && open(e.target.value)}
          tabIndex={-1}
          className="pointer-events-none absolute bottom-0 left-4 size-px opacity-0"
        />
      </div>
      <IconButton
        icon="chevron_right"
        label={t("dayrep.next")}
        disabled={date >= today}
        onClick={() => open(addDays(date, 1))}
      />
      {date !== today && (
        <ActionButton tone="outline" onClick={() => open(today)}>
          {t("dayrep.today")}
        </ActionButton>
      )}
    </div>
  );
}

/** Дозвіл, помилка імпорту, ПК або неповні дані — чому застосунків немає чи бракує. */
function UsageNotice({ r }: { r: DayReport }) {
  const { t } = useI18n();
  const { usage } = useWorkspace();
  const { access, error } = useUsageState();
  const note = (icon: string, text: string) => (
    <p className="t-body flex items-start gap-2.5 rounded-2xl bg-surface px-4 py-3 text-on-surface-variant">
      <Icon name={icon} size={20} className="shrink-0 text-on-surface-muted" />
      {text}
    </p>
  );
  if (error !== null) {
    return (
      <ErrorCard title={t("usage.failed")} message={error} onRetry={() => void usage.sync()} />
    );
  }
  if (access === "denied") {
    return (
      <section className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <h2 className="t-task font-semibold">{t("usage.accessTitle")}</h2>
        <UsageAccess />
      </section>
    );
  }
  if (access === "unsupported") return note("smartphone", t("usage.pc"));
  if (access === "granted" && r.usage === "none") return note("info", t("dayrep.notCollected"));
  if (r.usage === "partial") return note("info", t("dayrep.partial"));
  return null;
}

function Totals({ r }: { r: DayReport }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const x = r.totals;
  const time = (min: number | null) => (min === null ? null : formatMinutes(min, t));
  const tiles: { key: string; label: string; value: string | null; note: string }[] = [
    {
      key: "focus",
      label: t("dayrep.focus"),
      value: time(x.focusMinutes),
      note: t("dayrep.focusNote"),
    },
    {
      key: "plan",
      label: t("dayrep.plan"),
      value: `${x.plannedDone} / ${x.planned}`,
      note: t("dayrep.planNote", { n: x.done }),
    },
    {
      key: "apps",
      label: t("dayrep.apps"),
      value: time(x.appMinutes),
      note: t("dayrep.appsNote", { n: x.switches ?? 0 }),
    },
    {
      key: "distracting",
      label: t("dayrep.distracting"),
      value: time(x.distractingInBlocksMinutes),
      note: t("dayrep.distractingNote", { time: time(x.distractingMinutes) ?? "" }),
    },
    {
      key: "untracked",
      label: t("dayrep.untracked"),
      value: time(x.untrackedMinutes),
      note: t("dayrep.untrackedNote"),
    },
  ];
  return (
    <section
      aria-label={t("dayrep.totals")}
      className={cn("grid gap-3", layout === "expanded" ? "grid-cols-5" : "grid-cols-2")}
    >
      {tiles.map((tile) => (
        <div
          key={tile.key}
          className={cn(
            "flex flex-col gap-0.5 rounded-2xl bg-surface p-3.5",
            tile.key === "untracked" && layout !== "expanded" && "col-span-2",
          )}
        >
          <span className="t-meta text-on-surface-variant">{tile.label}</span>
          {tile.value === null ? (
            <span className="t-big text-on-surface-muted">—</span>
          ) : (
            <span
              className={cn(layout === "compact-landscape" ? "t-title" : "t-big", "tabular-nums")}
            >
              {tile.value}
            </span>
          )}
          <span className="t-caption text-on-surface-muted">
            {tile.value === null ? t("dayrep.noData") : tile.note}
          </span>
        </div>
      ))}
    </section>
  );
}

const clock = (ms: number, r: DayReport) => wallOf(ms, r.timeZone).time;
const rangeText = (s: Span, r: DayReport) => `${clock(s.startMs, r)}–${clock(s.endMs, r)}`;

/** «09:14–09:36 · 22 хв» або «сеансів: 3 · 12 хв». */
const entryMeta = (e: LaneEntry, r: DayReport, t: TFunction) => {
  const when =
    e.spans.length === 1 && e.spans[0]
      ? rangeText(e.spans[0], r)
      : t("dayrep.times", { n: e.spans.length });
  return `${when} · ${formatDuration(e.ms, t)}`;
};

function Hours({
  r,
  withApps,
  closes,
  onOpen,
}: {
  r: DayReport;
  withApps: boolean;
  closes: readonly FocusClose[];
  onOpen(target: DetailTarget): void;
}) {
  const { t } = useI18n();
  const rows = reportRows(r, Date.now());
  const grid = withApps ? "grid-hour" : "grid-hour-tasks";
  return (
    <section aria-label={t("dayrep.hours")} className="rounded-2xl bg-surface px-3 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-1">
        <h2 className="t-task font-semibold">{t("dayrep.hours")}</h2>
        <span className="t-caption text-on-surface-muted">{t("dayrep.minutesOf")}</span>
      </div>
      <div className={cn(grid, "t-meta mt-3 items-center px-1 pb-2 text-on-surface-variant")}>
        <span />
        <span className="flex items-center gap-1.5">
          <Icon name="timer" size={16} />
          {t("dayrep.tasksLane")}
        </span>
        {withApps && (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="flex items-center gap-1.5">
              <Icon name="smartphone" size={16} />
              {t("dayrep.appsLane")}
            </span>
            <span className="t-caption flex items-center gap-1.5">
              <span aria-hidden="true" className="bg-distracting h-2 w-4 rounded-sm" />
              {t("dayrep.legendDistracting")}
            </span>
          </span>
        )}
      </div>
      <ol className="flex flex-col">
        {rows.map((row) =>
          row.kind === "gap" ? (
            <li
              key={row.key}
              className="t-meta flex items-center gap-2 border-t border-outline-variant px-1 py-2.5 text-on-surface-muted tabular-nums"
            >
              {rangeText(row, r)} · {t("dayrep.noData")}
            </li>
          ) : (
            <li key={row.key} className={cn(grid, "border-t border-outline-variant px-1 py-1.5")}>
              <button
                type="button"
                onClick={() => onOpen({ kind: "hour", startMs: row.startMs, endMs: row.endMs })}
                aria-label={t("dayrep.openHour", { hour: row.hour })}
                className="flex min-h-11 flex-col items-start rounded-lg py-1 text-left transition-state hover:bg-surface-high"
              >
                <span className="t-label tabular-nums">{row.hour}</span>
                {row.repeat && (
                  <span className="t-caption text-on-surface-muted">{t("dayrep.again")}</span>
                )}
                <Icon name="unfold_more" size={16} className="mt-0.5 text-on-surface-muted" />
              </button>
              <TaskLane row={row} r={r} onOpen={onOpen} />
              {withApps && (
                <AppLane
                  row={row}
                  r={r}
                  closes={closes.filter((c) => c.at >= row.startMs && c.at < row.endMs)}
                  onOpen={onOpen}
                />
              )}
            </li>
          ),
        )}
      </ol>
    </section>
  );
}

/** Смуга 60 хвилин години: де саме були записи. Точні числа — текстом поруч. */
function Track({ segments }: { segments: Segment[] }) {
  return (
    <div aria-hidden="true" className="relative mt-2.5 h-2 overflow-hidden rounded-sm bg-bg">
      {segments.map((s) => (
        <span
          key={s.from}
          className={cn(
            "absolute inset-y-0",
            s.category === null
              ? "bg-accent"
              : s.category === "distracting"
                ? "bg-distracting"
                : s.category === "work"
                  ? "bg-on-surface"
                  : "bg-outline",
          )}
          style={{ left: `${s.from * 100}%`, width: `max(${(s.to - s.from) * 100}%, 2px)` }}
        />
      ))}
    </div>
  );
}

const rowClass =
  "-mx-1.5 flex min-h-11 flex-col justify-center rounded-lg px-1.5 py-1 text-left transition-state hover:bg-surface-high";

function More({ n, onClick }: { n: number; onClick(): void }) {
  const { t } = useI18n();
  return n > 0 ? (
    <button type="button" onClick={onClick} className={cn(rowClass, "t-meta text-accent")}>
      {t("dayrep.more", { n })}
    </button>
  ) : null;
}

function TaskLane({
  row,
  r,
  onOpen,
}: {
  row: HourView;
  r: DayReport;
  onOpen(target: DetailTarget): void;
}) {
  const { t } = useI18n();
  const tasks = useTaskActions();
  const line = (key: string, taskId: string | null, body: ReactNode) =>
    taskId ? (
      <button key={key} type="button" onClick={() => tasks.open(taskId)} className={rowClass}>
        {body}
      </button>
    ) : (
      <div key={key} className={cn(rowClass, "hover:bg-transparent")}>
        {body}
      </div>
    );
  const entry = (e: TaskEntry) =>
    line(
      e.key,
      e.taskId,
      <>
        <span className="t-label line-clamp-2">{e.title ?? t("dayrep.noTask")}</span>
        <span className="t-caption text-on-surface-variant tabular-nums">
          {entryMeta(e, r, t)}
          {e.running && ` · ${t("dayrep.running")}`}
        </span>
      </>,
    );
  return (
    <div className="flex min-w-0 flex-col">
      <Track segments={row.taskSegments} />
      {row.tasks.slice(0, LANE_MAX).map(entry)}
      <More
        n={row.tasks.length - LANE_MAX}
        onClick={() => onOpen({ kind: "hour", startMs: row.startMs, endMs: row.endMs })}
      />
      {row.done.map((d) =>
        line(
          `done:${d.taskId}`,
          d.taskId,
          <>
            <span className="t-label line-clamp-2">{d.title}</span>
            <span className="t-caption flex items-center gap-1 text-accent tabular-nums">
              <Icon name="check_circle" size={16} filled />
              {clock(d.atMs, r)} · {t("dayrep.done")}
            </span>
          </>,
        ),
      )}
      {row.plan.map((p) =>
        line(
          `plan:${p.taskId}:${p.startAt}`,
          p.taskId,
          <>
            <span className="t-label line-clamp-2 text-on-surface-variant">{p.title}</span>
            <span className="t-caption text-on-surface-muted tabular-nums">
              {rangeText({ startMs: Date.parse(p.startAt), endMs: Date.parse(p.endAt) }, r)} ·{" "}
              {t(p.status === "missed" ? "dayrep.missed" : "dayrep.upcoming")}
            </span>
          </>,
        ),
      )}
      {!row.tasks.length && !row.done.length && !row.plan.length && (
        <p className="t-caption py-2 text-on-surface-muted">{t("dayrep.noTimer")}</p>
      )}
    </div>
  );
}

function AppLane({
  row,
  r,
  closes,
  onOpen,
}: {
  row: HourView;
  r: DayReport;
  /** Натискання «Закрити» у вікні з планом за цю годину. */
  closes: readonly FocusClose[];
  onOpen(target: DetailTarget): void;
}) {
  const { t } = useI18n();
  const entry = (a: AppEntry) => (
    <button
      key={a.key}
      type="button"
      onClick={() => onOpen({ kind: "app", pkg: a.key })}
      className={rowClass}
    >
      <span className="t-label flex max-w-full items-center gap-1.5">
        <span className="truncate">{a.title}</span>
        {a.category === "distracting" && (
          <span role="img" aria-label={t("usage.cat.distracting")} className="inline-flex">
            <Icon name="notification_important" size={16} className="text-danger" />
          </span>
        )}
      </span>
      <span className="t-caption text-on-surface-variant tabular-nums">{entryMeta(a, r, t)}</span>
    </button>
  );
  return (
    <div className="flex min-w-0 flex-col">
      <Track segments={row.appSegments} />
      {row.apps.slice(0, LANE_MAX).map(entry)}
      <More
        n={row.apps.length - LANE_MAX}
        onClick={() => onOpen({ kind: "hour", startMs: row.startMs, endMs: row.endMs })}
      />
      {closes.length > 0 && (
        <p className="t-caption flex items-start gap-1 py-1 text-danger tabular-nums">
          <Icon name="close" size={16} className="shrink-0" />
          {t("block.closedAt", { times: closes.map((c) => clock(c.at, r)).join(", ") })}
        </p>
      )}
      {row.apps.length === 0 && (
        <p className="t-caption py-2 text-on-surface-muted">
          {t(r.usage === "full" && row.startMs < Date.now() ? "dayrep.noApps" : "dayrep.noData")}
        </p>
      )}
    </div>
  );
}

function TopApps({ r, onOpen }: { r: DayReport; onOpen(target: DetailTarget): void }) {
  const { t } = useI18n();
  const apps = r.totals.topApps;
  const max = Math.max(1, ...apps.map((a) => a.ms));
  return (
    <section className="rounded-2xl bg-surface p-4">
      <h2 className="t-task font-semibold">{t("dayrep.top")}</h2>
      {apps.length === 0 ? (
        <p className="t-body mt-2 text-on-surface-muted">
          {t(r.usage === "none" ? "dayrep.notCollected" : "dayrep.topEmpty")}
        </p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1">
          {apps.map((a) => (
            <li key={a.pkg}>
              <button
                type="button"
                onClick={() => onOpen({ kind: "app", pkg: a.pkg })}
                className="-mx-2 flex w-[calc(100%+var(--s-4))] flex-col gap-1.5 rounded-lg px-2 py-2 text-left transition-state hover:bg-surface-high"
              >
                <span className="flex w-full items-baseline justify-between gap-3">
                  <span className="t-label truncate">{a.label}</span>
                  <span className="t-label shrink-0 tabular-nums">{formatDuration(a.ms, t)}</span>
                </span>
                <span aria-hidden="true" className="h-2 w-full overflow-hidden rounded-sm bg-bg">
                  <span
                    className={cn(
                      "block h-full rounded-sm",
                      a.category === "distracting"
                        ? "bg-distracting"
                        : a.category === "work"
                          ? "bg-on-surface"
                          : "bg-outline",
                    )}
                    style={{ width: `${(a.ms / max) * 100}%` }}
                  />
                </span>
                <span className="flex w-full items-center justify-between gap-3">
                  <CategoryMark category={a.category} />
                  <span className="t-caption text-on-surface-muted">
                    {t("dayrep.times", { n: a.sessions })}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
