import { cn, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import {
  type DayPlanResult,
  deviceTimeZone,
  type PlanBlock,
  type PlanItem,
  type ProjectWithStats,
  planSummaryText,
  type TaskView,
  wallOf,
} from "@study/workspace-module";
import { type ReactNode, useEffect, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import {
  buildTimeline,
  KIND_ICON,
  overflowQuestion,
  pastRange,
  planThreadId,
  restorePlanInput,
  type TimelineRow,
} from "../../shared/dayPlan";
import { FocusSign } from "../../shared/focusUi";
import { longDate, todayLocal } from "../../shared/format";
import { formatMinutes } from "../../shared/timer";
import { useTimerActions } from "../../shared/timerActions";
import {
  ActionButton,
  AgentMark,
  Empty,
  ErrorCard,
  PriorityMark,
  SectionTitle,
  TaskCheck,
  useTaskActions,
} from "../../shared/ui";
import { type PlanEntry, PlanTaskSheet } from "./PlanTaskSheet";
import { ViewSwitch } from "./ViewSwitch";

/** «Зараз», що оновлюється раз на `ms` (лінія «зараз», минулі блоки). */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Годинник ISO-моменту в поясі пристрою: «18:30». */
export const clockAt = (iso: string) => wallOf(Date.parse(iso), deviceTimeZone()).time;

/** Перерахунок плану, поки екран відкритий: «зараз» рухається — минуле не заповнюється. */
const REPLAN_MS = 5 * 60_000;

/**
 * «План дня» (SCREENS §21, макети 27 і D5): hero агента, «Не вміщається · N», таймлайн від
 * «зараз» із задачами в блоках, меню задачі (§22). Компонує `ws.day.plan`; кожна зміна —
 * мутація, після якої план перечитується.
 */
export function DayPlanScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const actions = useTaskActions();
  const agent = useAgentUi();
  const today = todayLocal();
  const plan = useCommand<DayPlanResult>("ws.day.plan", {});
  const tasks = useCommand<TaskView[]>("ws.task.list", {});
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
  const names = new Map(projects.data?.map((p) => [p.id, p.name]));
  const byId = new Map(tasks.data?.map((x) => [x.id, x]));
  const [menu, setMenu] = useState<PlanEntry | null>(null);
  const now = useNow();
  const expanded = layout === "expanded";
  const { retry } = plan;
  useEffect(() => {
    const id = setInterval(retry, REPLAN_MS);
    return () => clearInterval(id);
  }, [retry]);
  // ПК: праворуч — розмова «План дня», якщо вона вже є.
  const { setThreadId } = agent;
  const { invoke } = useWorkspace();
  useEffect(() => {
    if (!expanded) return;
    let alive = true;
    void (async () => {
      const id = await planThreadId();
      const list = await invoke<{ id: string }[]>("agent.thread.list", { limit: 200 });
      if (alive && list.some((x) => x.id === id)) setThreadId(id);
    })().catch((e: unknown) => console.warn("workspace: could not open the day plan chat", e));
    return () => {
      alive = false;
    };
  }, [expanded, invoke, setThreadId]);

  const p = plan.data;
  const header = {
    title: t("plan.title"),
    large: true,
    meta: (
      <span className="t-label font-normal text-on-surface-variant normal-case tracking-normal">
        {longDate(today, locale)}
        {p?.templateName ? ` · ${p.templateName}` : ""}
      </span>
    ),
    actions: expanded ? (
      <>
        <ViewSwitch value="plan" />
        <ActionButton
          icon="tune"
          tone="outline"
          onClick={() => go({ tab: "today", view: "template" })}
        >
          {t("template.title")}
        </ActionButton>
        <ActionButton
          tone="accent"
          icon="add"
          onClick={() => actions.quick(undefined, { planDate: today })}
        >
          {t("plan.addTask")}
        </ActionButton>
      </>
    ) : (
      <IconButton
        icon="tune"
        label={t("template.title")}
        onClick={() => go({ tab: "today", view: "template" })}
      />
    ),
  };

  const open = (e: PlanEntry) => setMenu(e);
  let body: ReactNode;
  if (plan.status === "error") {
    body = <ErrorCard title={t("plan.error")} message={plan.message} onRetry={plan.retry} />;
  } else if (!p) {
    body = <PlanSkeleton />;
  } else {
    const hero = <Hero plan={p} />;
    const overflow = p.overflow.length > 0 && (
      <Overflow plan={p} names={names} byId={byId} onOpen={open} />
    );
    const noTemplate = !p.templateId && <NoTemplate date={p.date} />;
    const empty = p.items.length === 0 && p.overflow.length === 0 && p.done.length === 0 && (
      <Empty
        icon="event_available"
        title={t("plan.empty")}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <ActionButton
              tone="accent"
              icon="add"
              onClick={() => actions.quick(undefined, { planDate: today })}
            >
              {t("plan.addTask")}
            </ActionButton>
            <ActionButton icon="auto_fix_high" onClick={() => void agent.planDay()}>
              {t("plan.askAgent")}
            </ActionButton>
          </div>
        }
      />
    );
    const timeline = (
      <Timeline plan={p} now={now} byId={byId} names={names} onOpen={open} today={today} />
    );
    const skipped = p.skipped.length > 0 && <Skipped plan={p} />;
    if (expanded) {
      body = (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] items-start gap-6">
          <div className="flex flex-col gap-3">
            {noTemplate}
            {empty}
            {timeline}
            {skipped}
          </div>
          <div className="flex flex-col gap-3">
            <FocusSign />
            <Summary plan={p} />
            {overflow}
            <NowCard plan={p} now={now} />
            <NotifyCard plan={p} names={byId} />
          </div>
        </div>
      );
    } else if (layout === "compact-landscape" || layout === "medium") {
      body = (
        <div className="grid grid-cols-2 items-start gap-6 pb-fab">
          <div className="flex flex-col gap-3">
            <ViewSwitch value="plan" block />
            <FocusSign />
            {hero}
            {overflow}
            {noTemplate}
          </div>
          <div className="flex flex-col gap-3">
            {empty}
            {timeline}
            {skipped}
          </div>
        </div>
      );
    } else {
      body = (
        <div className="flex flex-col gap-3 pb-fab">
          <ViewSwitch value="plan" block />
          <FocusSign />
          {hero}
          {noTemplate}
          {overflow}
          {empty}
          {timeline}
          {skipped}
        </div>
      );
    }
  }
  return (
    <>
      <ScreenShell header={header} primary={body} />
      <PlanTaskSheet
        entry={menu}
        task={menu ? byId.get(menu.taskId) : undefined}
        projectName={menu?.projectId ? (names.get(menu.projectId) ?? null) : t("inbox")}
        today={today}
        onClose={() => setMenu(null)}
      />
    </>
  );
}

function PlanSkeleton() {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-3" aria-busy aria-label={t("plan.loading")}>
      <Skeleton className="h-32 rounded-3xl" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-24 rounded-2xl" />
      ))}
    </section>
  );
}

const taskCount = (p: DayPlanResult) => new Set(p.items.map((i) => i.taskId)).size;
const plannedMinutes = (p: DayPlanResult) => p.items.reduce((n, i) => n + i.minutes, 0);

/** Hero агента: `summary` (LLM) або шаблонний текст; «5 задач · 2 год 30 хв · прийнято 07:12». */
function Hero({ plan }: { plan: DayPlanResult }) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const [busy, setBusy] = useState(false);
  const accept = async () => {
    setBusy(true);
    try {
      await mutate("ws.day.accept", { date: plan.date });
      agent.notice(t("plan.accepted"));
    } catch (e) {
      console.error("workspace: accepting the day plan failed", e);
      agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const text = plan.summary ?? heroText(plan, t, locale);
  return (
    <section aria-label={t("plan.hero")} className="bg-brief rounded-3xl p-4 pr-5">
      <div className="t-meta flex items-center gap-2.5 text-on-hero-muted uppercase tracking-wide">
        <AgentMark ghost small />
        {t("plan.hero")}
      </div>
      <p className="t-task mt-2.5 text-on-hero">{text}</p>
      <p className="t-meta mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-on-hero-muted">
        <span>{t("plan.tasks", { n: taskCount(plan) })}</span>
        <span>{t("plan.focus", { time: formatMinutes(plannedMinutes(plan), t) })}</span>
        {plan.status === "accepted" && plan.acceptedAt ? (
          <span>{t("plan.acceptedAt", { time: clockAt(plan.acceptedAt) })}</span>
        ) : (
          <span>{t("plan.draft")}</span>
        )}
      </p>
      {plan.status !== "accepted" && plan.items.length > 0 && (
        <div className="mt-3">
          <ActionButton
            tone="accent"
            icon="check"
            disabled={busy || readOnly}
            onClick={() => void accept()}
          >
            {t("plan.accept")}
          </ActionButton>
        </div>
      )}
    </section>
  );
}

/**
 * Шаблонний текст hero без LLM (офлайн, без ключа): головна задача з найбільшим балом і її час,
 * плюс скільки не вміщається.
 */
function heroText(plan: DayPlanResult, t: ReturnType<typeof useI18n>["t"], locale: "uk" | "en") {
  const main = [...plan.items].sort((a, b) => b.score - a.score)[0];
  if (!main) return planSummaryText(plan, locale);
  const over = new Set(plan.overflow.map((o) => o.taskId)).size;
  return [
    t("plan.heroMain", { title: main.title, time: main.start }),
    over ? t("plan.heroOver", { n: over }) : t("plan.heroFits"),
  ].join(" ");
}

/** «Не вміщається · N»: «На завтра обидві / всі» або «Вибрати…» (питання в розмові «План дня»). */
function Overflow({
  plan,
  names,
  byId,
  onOpen,
}: {
  plan: DayPlanResult;
  names: Map<string, string>;
  byId: Map<string, TaskView>;
  onOpen(e: PlanEntry): void;
}) {
  const { t } = useI18n();
  const { mutate, invoke, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const [busy, setBusy] = useState(false);
  const list = plan.overflow.filter(
    (o, i) => plan.overflow.findIndex((x) => x.taskId === o.taskId) === i,
  );
  const shown = list.slice(0, 3);
  const fail = (e: unknown) => {
    console.error("workspace: changing the day plan failed", e);
    agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
  };
  const allTomorrow = async () => {
    setBusy(true);
    try {
      const before = await Promise.all(
        list.map((o) => invoke<TaskView>("ws.task.get", { id: o.taskId })),
      );
      for (const o of list) await mutate("ws.day.move", { taskId: o.taskId, to: "tomorrow" });
      agent.notice(t("plan.movedN", { n: list.length }), {
        label: t("common.undo"),
        run: () => {
          void (async () => {
            for (const b of before) await mutate("ws.task.update", restorePlanInput(b));
          })().catch(fail);
        },
      });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const choose = async () => {
    setBusy(true);
    try {
      const threadId = await planThreadId();
      const input = await overflowQuestion(plan.date, list, threadId, {
        question: t("plan.ask.question"),
        text: t("plan.ask.text", { n: list.length }),
        threadTitle: t("agent.planThread"),
        detail: (o) =>
          [
            estimate(o.minutes, t),
            ...(byId.get(o.taskId) ? [`P${byId.get(o.taskId)?.priority}`] : []),
            t("plan.ask.toTomorrow"),
          ].join(" · "),
        keep: t("plan.ask.keep"),
        keepDetail: t("plan.ask.keepDetail"),
      });
      const r = await mutate<{ thread: { id: string } }>("agent.question.create", input);
      agent.open(r.thread.id);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      aria-label={t("plan.overflow", { n: list.length })}
      className="flex flex-col gap-2 rounded-2xl border border-outline-variant bg-surface-low p-4"
    >
      <h2 className="t-section text-on-surface-muted">{t("plan.overflow", { n: list.length })}</h2>
      <ul className="flex flex-col">
        {shown.map((o) => (
          <li key={o.taskId}>
            <button
              type="button"
              onClick={() =>
                onOpen({
                  taskId: o.taskId,
                  title: o.title,
                  projectId: o.projectId,
                  minutes: o.minutes,
                  start: null,
                  end: null,
                })
              }
              className="flex min-h-11 w-full items-center gap-3 rounded-lg text-left transition-state hover:bg-surface"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="t-body truncate">{o.title}</span>
                {o.reason !== "no_capacity" && (
                  <span className="t-caption text-on-surface-muted">
                    {t(`plan.reason.${o.reason}`)}
                    {o.projectId && names.get(o.projectId) ? ` · ${names.get(o.projectId)}` : ""}
                  </span>
                )}
              </span>
              <span className="t-meta shrink-0 text-on-surface-muted tabular-nums">
                {estimate(o.minutes, t)}
                {byId.get(o.taskId) ? ` · P${byId.get(o.taskId)?.priority}` : ""}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > shown.length && (
        <p className="t-meta text-on-surface-muted">
          {t("plan.more", { n: list.length - shown.length })}
        </p>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        <ActionButton disabled={busy || readOnly} onClick={() => void allTomorrow()}>
          {list.length === 2
            ? t("plan.tomorrowBoth")
            : list.length === 1
              ? t("plan.tomorrowOne")
              : t("plan.tomorrowAll", { n: list.length })}
        </ActionButton>
        <ActionButton tone="outline" disabled={busy || readOnly} onClick={() => void choose()}>
          {t("plan.choose")}
        </ActionButton>
      </div>
    </section>
  );
}

/** «~25 хв», «~1 год». */
export const estimate = (minutes: number, t: ReturnType<typeof useI18n>["t"]) =>
  `~${formatMinutes(minutes, t)}`;

function NoTemplate({ date }: { date: string }) {
  const { t, locale } = useI18n();
  const day = new Intl.DateTimeFormat(locale === "uk" ? "uk-UA" : "en-GB", {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-4">
      <p className="t-title">{t("plan.noTemplate", { day })}</p>
      <p className="t-body text-on-surface-variant">{t("plan.noTemplateText")}</p>
      <ActionButton icon="tune" onClick={() => go({ tab: "today", view: "template" })}>
        {t("plan.pickTemplate", { day })}
      </ActionButton>
    </div>
  );
}

function Timeline({
  plan,
  now,
  byId,
  names,
  onOpen,
  today,
}: {
  plan: DayPlanResult;
  now: number;
  byId: Map<string, TaskView>;
  names: Map<string, string>;
  onOpen(e: PlanEntry): void;
  today: string;
}) {
  const { t } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const [showPast, setShowPast] = useState(false);
  const tl = buildTimeline(plan, now);
  const tz = deviceTimeZone();
  const range = pastRange(tl.past, tz);
  const pastLabels = [
    ...new Set(
      tl.past.flatMap((r) =>
        r.kind === "block" ? [r.block.label ?? t(`kind.${r.block.kind}`)] : [],
      ),
    ),
  ];
  const isToday = plan.date === today;
  const row = (r: TimelineRow, key: string) => (
    <TimelineEntry key={key} row={r} byId={byId} names={names} onOpen={onOpen} today={today} />
  );
  const reset = async () => {
    try {
      await mutate("ws.day.blocks.set", { date: plan.date, blocks: null });
      agent.notice(t("plan.blocksReset"));
    } catch (e) {
      console.error("workspace: resetting the day blocks failed", e);
      agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
    }
  };
  return (
    <section aria-label={t("plan.timeline")} className="flex flex-col gap-2">
      {plan.customBlocks && (
        <p className="t-meta flex flex-wrap items-center gap-2 text-on-surface-variant">
          <Icon name="edit_calendar" size={16} />
          {t("plan.customBlocks")}
          <button
            type="button"
            disabled={readOnly}
            onClick={() => void reset()}
            className="t-label text-accent touch:min-h-11"
          >
            {t("plan.resetBlocks")}
          </button>
        </p>
      )}
      {range && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={showPast}
            onClick={() => setShowPast((v) => !v)}
            className="flex min-h-12 items-center gap-3 rounded-2xl border border-outline-variant px-4 py-2 text-left transition-state hover:bg-surface"
          >
            <span className="t-meta shrink-0 font-mono text-on-surface-muted tabular-nums">
              {range}
            </span>
            <span className="t-label min-w-0 flex-1 truncate text-on-surface-variant">
              {pastLabels.join(" · ")}
            </span>
            {plan.done.length > 0 && (
              <span className="t-caption shrink-0 text-on-surface-muted">
                {t("plan.doneN", { n: plan.done.length })}
              </span>
            )}
            <Icon name={showPast ? "expand_less" : "expand_more"} size={20} />
          </button>
          {showPast && (
            <div className="flex flex-col gap-2 opacity-70">
              {tl.past.map((r, i) => row(r, `past-${i}`))}
              {plan.done.length > 0 && <DoneList plan={plan} byId={byId} />}
            </div>
          )}
        </div>
      )}
      {!range && plan.done.length > 0 && <DoneList plan={plan} byId={byId} />}
      {isToday && <NowLine now={now} />}
      {tl.current && row(tl.current, "current")}
      {tl.upcoming.map((r, i) => row(r, `up-${i}`))}
    </section>
  );
}

function NowLine({ now }: { now: number }) {
  const { t } = useI18n();
  const time = wallOf(now, deviceTimeZone()).time;
  return (
    <div className="flex items-center gap-2">
      <span className="sr-only">{t("plan.now", { time })}</span>
      <span className="t-caption rounded-full bg-accent px-2 py-0.5 font-mono font-semibold text-on-accent tabular-nums">
        {time}
      </span>
      <span aria-hidden="true" className="h-0.5 flex-1 rounded-full bg-accent" />
    </div>
  );
}

function DoneList({ plan, byId }: { plan: DayPlanResult; byId: Map<string, TaskView> }) {
  const { t } = useI18n();
  const actions = useTaskActions();
  return (
    <ul aria-label={t("plan.done")} className="flex flex-col gap-1 pl-14">
      {plan.done.map((d) => {
        const task = byId.get(d.taskId);
        return (
          <li key={d.taskId} className="flex min-h-11 items-center gap-3">
            <TaskCheck
              done
              label={t("row.reopen", { title: d.title })}
              onClick={() => task && actions.toggle(task)}
            />
            <span className="t-body truncate text-on-surface-muted line-through">{d.title}</span>
          </li>
        );
      })}
    </ul>
  );
}

function blockTitle(b: PlanBlock, t: ReturnType<typeof useI18n>["t"]): string {
  const kind = t(`kind.${b.kind}`);
  if (!b.label || b.label === kind) return kind;
  return b.kind === "focus" ? `${kind} · ${b.label}` : b.label;
}

function TimelineEntry({
  row,
  byId,
  names,
  onOpen,
  today,
}: {
  row: TimelineRow;
  byId: Map<string, TaskView>;
  names: Map<string, string>;
  onOpen(e: PlanEntry): void;
  today: string;
}) {
  const { t } = useI18n();
  const start = row.kind === "block" ? row.block.start : row.item.start;
  return (
    <div className="flex gap-3">
      <span className="t-meta w-11 shrink-0 pt-3 font-mono text-on-surface-muted tabular-nums">
        {start}
      </span>
      <div className="min-w-0 flex-1">
        {row.kind === "item" ? (
          <ul className="flex flex-col rounded-2xl bg-surface p-1.5">
            <ItemRow item={row.item} byId={byId} names={names} onOpen={onOpen} today={today} />
          </ul>
        ) : (
          <BlockCard block={row.block} title={blockTitle(row.block, t)}>
            {row.items.length > 0 && (
              <ul className="flex flex-col gap-1 pt-1">
                {row.items.map((it) => (
                  <ItemRow
                    key={`${it.taskId}:${it.part?.n ?? 0}`}
                    item={it}
                    byId={byId}
                    names={names}
                    onOpen={onOpen}
                    today={today}
                  />
                ))}
              </ul>
            )}
          </BlockCard>
        )}
      </div>
    </div>
  );
}

/** Картка блоку: фокус — акцентний контур, спортзал — помаранчевий знак Sport, сон — штрихування. */
export function BlockCard({
  block,
  title,
  children,
  sub,
}: {
  block: Pick<PlanBlock, "kind" | "start" | "end" | "nudge" | "source">;
  title: string;
  children?: ReactNode;
  sub?: string;
}) {
  const { t } = useI18n();
  const focus = block.kind === "focus";
  const gym = block.kind === "gym";
  return (
    <section
      aria-label={title}
      className={cn(
        "flex flex-col gap-1 rounded-2xl p-2.5",
        focus ? "ring-accent-soft bg-surface" : "bg-surface",
        block.kind === "sleep" && "bg-hatch",
      )}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-lg",
            focus
              ? "bg-accent-container text-accent"
              : gym
                ? "bg-sport-soft text-sport"
                : "bg-surface-high text-on-surface-variant",
          )}
        >
          <Icon name={KIND_ICON[block.kind]} size={18} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-label truncate">{title}</span>
          <span className="t-caption truncate text-on-surface-muted tabular-nums">
            {sub ??
              [
                `${block.start}–${block.end}`,
                ...(block.nudge ? [t("plan.nudges")] : []),
                ...(block.kind === "sleep" ? [t("plan.quiet")] : []),
              ].join(" · ")}
          </span>
        </span>
        {gym && block.source === "sport" && (
          <span className="t-caption shrink-0 font-semibold tracking-wide text-sport uppercase">
            Sport
          </span>
        )}
        {focus && block.nudge && (
          <Icon name="notifications" size={18} className="shrink-0 text-accent" />
        )}
      </div>
      {children}
    </section>
  );
}

function ItemRow({
  item,
  byId,
  names,
  onOpen,
  today,
}: {
  item: PlanItem;
  byId: Map<string, TaskView>;
  names: Map<string, string>;
  onOpen(e: PlanEntry): void;
  today: string;
}) {
  const { t } = useI18n();
  const actions = useTaskActions();
  const timer = useTimerActions();
  const task = byId.get(item.taskId);
  const timing = timer.current?.entry.taskId === item.taskId;
  const meta = [
    `${item.start}–${item.end}`,
    estimate(item.minutes, t),
    ...(item.projectId && names.get(item.projectId) ? [names.get(item.projectId) as string] : []),
    ...(task?.dueLocalDate === today ? [t("plan.dueToday")] : []),
  ].join(" · ");
  return (
    <li className="flex min-h-12 items-center gap-3 rounded-xl bg-bg px-2.5 py-1.5">
      <TaskCheck
        done={task?.status === "done"}
        label={t("row.complete", { title: item.title })}
        onClick={() => task && actions.toggle(task)}
      />
      <button
        type="button"
        onClick={() =>
          onOpen({
            taskId: item.taskId,
            title: item.title,
            projectId: item.projectId,
            minutes: item.minutes,
            start: item.start,
            end: item.end,
          })
        }
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-body truncate">
            {item.title}
            {item.part && (
              <span className="text-on-surface-muted">
                {" "}
                · {item.part.n}/{item.part.of}
              </span>
            )}
          </span>
          <span className="t-caption truncate text-on-surface-muted tabular-nums">{meta}</span>
        </span>
        {item.conflicts.length > 0 && (
          <span role="img" aria-label={t("plan.conflict")} title={t("plan.conflict")}>
            <Icon name="warning" size={18} className="text-danger" />
          </span>
        )}
        {timing && <Icon name="timer" size={18} filled className="text-accent" />}
        {task && task.priority < 4 && <PriorityMark priority={task.priority} />}
      </button>
    </li>
  );
}

/** «Не сьогодні»: прибрані з плану задачі з «Повернути». */
function Skipped({ plan }: { plan: DayPlanResult }) {
  const { t } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const back = async (taskId: string) => {
    try {
      await mutate("ws.day.unskip", { taskId, date: plan.date });
    } catch (e) {
      console.error("workspace: unskipping failed", e);
      agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
    }
  };
  return (
    <section>
      <SectionTitle title={t("plan.skipped")} count={plan.skipped.length} />
      <ul className="flex flex-col">
        {plan.skipped.map((s) => (
          <li key={s.taskId} className="flex min-h-11 items-center gap-3">
            <span className="t-body min-w-0 flex-1 truncate text-on-surface-variant">
              {s.title}
            </span>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => void back(s.taskId)}
              className="t-label shrink-0 text-accent touch:min-h-11"
            >
              {t("plan.unskip")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** ПК: «Підсумок» — задачі, фокус, вільно + текст агента. */
function Summary({ plan }: { plan: DayPlanResult }) {
  const { t, locale } = useI18n();
  const h = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  return (
    <section
      aria-label={t("plan.summary")}
      className="flex flex-col gap-3 rounded-2xl bg-surface p-4"
    >
      <h2 className="t-section text-on-surface-muted">{t("plan.summary")}</h2>
      <dl className="grid grid-cols-3 gap-3">
        {[
          [String(taskCount(plan)), t("plan.stat.tasks")],
          [h(plannedMinutes(plan)), t("plan.stat.focus")],
          [h(plan.freeMin), t("plan.stat.free")],
        ].map(([v, l]) => (
          <div key={l} className="flex flex-col">
            <dt className="t-caption order-2 text-on-surface-muted">{l}</dt>
            <dd className="t-big order-1 tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="t-body text-on-surface-variant">{plan.summary ?? heroText(plan, t, locale)}</p>
      <p className="t-meta text-on-surface-muted">
        {plan.status === "accepted" && plan.acceptedAt
          ? t("plan.acceptedAt", { time: clockAt(plan.acceptedAt) })
          : t("plan.draft")}
      </p>
    </section>
  );
}

/** ПК: «Зараз» — блок, що йде, і таймер (сигнали T1/T6; решта — W8f/W8j). */
function NowCard({ plan, now }: { plan: DayPlanResult; now: number }) {
  const { t } = useI18n();
  const timer = useTimerActions();
  const block = plan.blocks.find((b) => Date.parse(b.startAt) <= now && now < Date.parse(b.endAt));
  const busy = Boolean(timer.current) || block?.kind === "gym" || block?.kind === "sleep";
  return (
    <section
      aria-label={t("plan.nowTitle")}
      className="flex flex-col gap-2 rounded-2xl bg-surface p-4"
    >
      <h2 className="t-section text-on-surface-muted">
        {t("plan.nowTitle")} · {busy ? t("plan.nowBusy") : t("plan.nowFree")}
      </h2>
      <ul className="flex flex-col gap-2">
        <li className="flex items-center gap-3">
          <span className="t-caption flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-high font-mono">
            T1
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="t-label">{t("plan.signal.timer")}</span>
            <span className="t-caption truncate text-on-surface-muted">
              {timer.current
                ? (timer.current.taskTitle ?? t("plan.signal.timerOn"))
                : t("plan.signal.timerOff")}
            </span>
          </span>
        </li>
        <li className="flex items-center gap-3">
          <span className="t-caption flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-high font-mono">
            T6
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="t-label">{t("plan.signal.template")}</span>
            <span className="t-caption truncate text-on-surface-muted">
              {block
                ? `${blockTitle(block, t)} ${block.start}–${block.end}`
                : t("plan.signal.noBlock")}
            </span>
          </span>
        </li>
      </ul>
    </section>
  );
}

/** ПК: «Сповіщення сьогодні» — ранковий план, моменти підказок, тихі години, правила. */
function NotifyCard({ plan, names }: { plan: DayPlanResult; names: Map<string, TaskView> }) {
  const { t } = useI18n();
  const rows: { time: string; label: string; state: string; accent?: boolean }[] = [];
  if (plan.morningAt) {
    rows.push({
      time: clockAt(plan.morningAt),
      label: t("plan.notify.morning"),
      state:
        plan.status === "accepted" && plan.acceptedAt
          ? t("plan.acceptedAt", { time: clockAt(plan.acceptedAt) })
          : t("plan.notify.planned"),
      accent: plan.status === "accepted",
    });
  }
  for (const n of plan.nudges) {
    rows.push({
      time: n.local,
      label: `${t(n.kind === "block_start" ? "plan.notify.start" : "plan.notify.notStarted")} · ${names.get(n.taskId)?.title ?? ""}`,
      state: n.kind === "block_start" ? t("plan.notify.planned") : t("plan.notify.conditional"),
    });
  }
  const quiet = plan.quiet.at(-1);
  if (quiet) {
    rows.push({
      time: clockAt(quiet.startAt),
      label: t("plan.notify.quiet"),
      state: t("plan.notify.until", { time: clockAt(quiet.endAt) }),
    });
  }
  return (
    <section
      aria-label={t("plan.notify")}
      className="flex flex-col gap-2 rounded-2xl bg-surface p-4"
    >
      <h2 className="t-section text-on-surface-muted">{t("plan.notify")}</h2>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <li key={`${r.time}-${r.label}`} className="flex items-baseline gap-3">
            <span className="t-meta w-11 shrink-0 font-mono text-on-surface-muted tabular-nums">
              {r.time}
            </span>
            <span className="t-body min-w-0 flex-1 truncate">{r.label}</span>
            <span
              className={cn(
                "t-caption shrink-0",
                r.accent ? "text-accent" : "text-on-surface-muted",
              )}
            >
              {r.state}
            </span>
          </li>
        ))}
      </ul>
      <p className="t-meta text-on-surface-muted">
        {plan.nudge.maxPerDay
          ? t("plan.notify.rulesMax", { min: plan.nudge.cooldownMin, n: plan.nudge.maxPerDay })
          : t("plan.notify.rules", { min: plan.nudge.cooldownMin })}
      </p>
    </section>
  );
}
