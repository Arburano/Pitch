import { cn, Icon, IconButton, ScreenShell, Sheet, Skeleton, useLayoutClass } from "@study/ui";
import {
  addDays,
  type BlockKind,
  type DayBlock,
  type DayPlanResult,
  type DayTemplateView,
  isoWeekday,
  minutesOf,
  type ProjectWithStats,
  WorkspaceError,
} from "@study/workspace-module";
import { type ReactNode, useId, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import {
  blockTimeProblem,
  dayBlocksOf,
  editBlocks,
  focusMinutes,
  KIND_ICON,
  KIND_ORDER,
  overlappingBlocks,
  TASK_KINDS,
} from "../../shared/dayPlan";
import { todayLocal, weekdayShort } from "../../shared/format";
import { formatMinutes } from "../../shared/timer";
import { ActionButton, Empty, ErrorCard } from "../../shared/ui";
import { BlockCard } from "./DayPlanScreen";

/** Понеділок — від нього рахуються підписи днів тижня 1…7. */
const MONDAY = "2026-12-21";
const weekdayLabel = (d: number, locale: "uk" | "en") =>
  weekdayShort(addDays(MONDAY, d - 1), locale);
const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;

/** «пн–пт», «сб, нд». */
function daysLabel(days: readonly number[], locale: "uk" | "en"): string {
  const sorted = [...days].sort((a, b) => a - b);
  const first = sorted[0];
  const last = sorted.at(-1);
  if (first === undefined || last === undefined) return "";
  const lower = (d: number) => weekdayLabel(d, locale).toLocaleLowerCase();
  if (sorted.length > 2 && last - first + 1 === sorted.length)
    return `${lower(first)}–${lower(last)}`;
  return sorted.map(lower).join(", ");
}

type Editing = { template: DayTemplateView; block: DayBlock | null } | null;

/**
 * «Шаблон дня» (SCREENS §20, макети 25–26): шаблони Будні / Вихідні / + Шаблон, плитки
 * Підйом / Ранковий план / Відбій, таймлайн блоків і шторка блоку («У шаблоні» / «Лише
 * сьогодні»). ПК — тиждень у 7 колонках і панель блоку праворуч.
 */
export function DayTemplateScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const templates = useCommand<DayTemplateView[]>("ws.day.template.list", {});
  const plan = useCommand<DayPlanResult>("ws.day.plan", {});
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [templateSheet, setTemplateSheet] = useState<{ template: DayTemplateView | null } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const expanded = layout === "expanded";
  const list = templates.data ?? [];
  const current =
    list.find((x) => x.id === selected) ??
    list.find((x) => x.id === plan.data?.templateId) ??
    list[0] ??
    null;

  const setup = async () => {
    setBusy(true);
    try {
      await mutate("ws.day.setup", {});
    } catch (e) {
      console.error("workspace: creating the default templates failed", e);
      agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const header = {
    title: t("template.title"),
    meta: current ? (
      <span className="t-label font-normal text-on-surface-variant normal-case tracking-normal">
        {current.name}
        {current.weekdays.length ? ` · ${daysLabel(current.weekdays, locale)}` : ""}
      </span>
    ) : undefined,
    back: (
      <IconButton
        icon="arrow_back"
        label={t("template.back")}
        onClick={() => go({ tab: "today", view: "plan" })}
      />
    ),
    actions: current ? (
      <IconButton
        icon="edit"
        label={t("template.edit")}
        onClick={() => setTemplateSheet({ template: current })}
      />
    ) : undefined,
  };

  let body: ReactNode;
  if (templates.status === "error") {
    body = (
      <ErrorCard
        title={t("template.error")}
        message={templates.message}
        onRetry={templates.retry}
      />
    );
  } else if (!templates.data) {
    body = (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-10 rounded-md" />
        <Skeleton className="h-20 rounded-2xl" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14 rounded-2xl" />
        ))}
      </div>
    );
  } else if (!current) {
    body = (
      <Empty
        icon="view_timeline"
        title={t("template.empty")}
        text={t("template.emptyText")}
        action={
          <ActionButton tone="accent" disabled={busy || readOnly} onClick={() => void setup()}>
            {t("template.setup")}
          </ActionButton>
        }
      />
    );
  } else {
    const picker = (
      <TemplatePicker
        list={list}
        value={current.id}
        onPick={setSelected}
        onAdd={() => setTemplateSheet({ template: null })}
      />
    );
    const tiles = (
      <Tiles template={current} onEdit={() => setTemplateSheet({ template: current })} />
    );
    const add = (
      <ActionButton
        icon="add"
        tone="outline"
        disabled={readOnly}
        onClick={() => setEditing({ template: current, block: null })}
      >
        {t("template.addBlock")}
      </ActionButton>
    );
    const total = (
      <p className="t-meta text-on-surface-variant">
        {t("template.focusTotal", { time: formatMinutes(focusMinutes(current.blocks), t) })}
      </p>
    );
    if (expanded) {
      body = (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="basis-1/3 shrink-0">{picker}</div>
            <div className="min-w-0 flex-1">{tiles}</div>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_var(--ws-agent-panel)] items-start gap-6">
            <WeekGrid
              templates={list}
              selected={editing?.block?.id ?? null}
              onPick={(template, block) => {
                setSelected(template.id);
                setEditing({ template, block });
              }}
            />
            <aside
              aria-label={t("template.blockPanel")}
              className="flex flex-col gap-3 rounded-2xl bg-surface p-4"
            >
              {editing ? (
                <>
                  <h2 className="t-title">
                    {editing.block ? t("template.blockEdit") : t("template.blockNew")}
                  </h2>
                  <BlockEditor
                    key={`${editing.template.id}:${editing.block?.id ?? "new"}`}
                    template={editing.template}
                    block={editing.block}
                    plan={plan.data ?? null}
                    onDone={() => setEditing(null)}
                  />
                </>
              ) : (
                <>
                  <p className="t-body text-on-surface-variant">{t("template.pickBlock")}</p>
                  {add}
                </>
              )}
              {total}
            </aside>
          </div>
        </div>
      );
    } else {
      const timeline = (
        <TemplateTimeline
          template={current}
          onPick={(block) => setEditing({ template: current, block })}
        />
      );
      body =
        layout === "compact-landscape" || layout === "medium" ? (
          <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] items-start gap-6 pb-6">
            <div className="flex flex-col gap-3">
              {picker}
              {tiles}
              {total}
              {add}
            </div>
            {timeline}
          </div>
        ) : (
          <div className="flex flex-col gap-3 pb-6">
            {picker}
            {tiles}
            {timeline}
            {total}
            <div>{add}</div>
          </div>
        );
    }
  }

  return (
    <>
      <ScreenShell header={header} primary={body} />
      {!expanded && (
        <Sheet
          open={editing !== null}
          onOpenChange={(o) => !o && setEditing(null)}
          title={editing?.block ? t("template.blockEdit") : t("template.blockNew")}
          description={editing ? editing.template.name : undefined}
          closeLabel={t("common.close")}
        >
          {editing && (
            <BlockEditor
              key={`${editing.template.id}:${editing.block?.id ?? "new"}`}
              template={editing.template}
              block={editing.block}
              plan={plan.data ?? null}
              onDone={() => setEditing(null)}
            />
          )}
        </Sheet>
      )}
      <Sheet
        open={templateSheet !== null}
        onOpenChange={(o) => !o && setTemplateSheet(null)}
        title={templateSheet?.template ? t("template.edit") : t("template.new")}
        closeLabel={t("common.close")}
      >
        {templateSheet && (
          <TemplateEditor
            key={templateSheet.template?.id ?? "new"}
            template={templateSheet.template}
            onDone={(id) => {
              setTemplateSheet(null);
              setSelected(id);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

function TemplatePicker({
  list,
  value,
  onPick,
  onAdd,
}: {
  list: DayTemplateView[];
  value: string;
  onPick(id: string): void;
  onAdd(): void;
}) {
  const { t } = useI18n();
  const { readOnly } = useWorkspace();
  return (
    <div className="flex items-center gap-1 rounded-md border border-outline-variant bg-surface-lowest p-1">
      <div role="radiogroup" aria-label={t("template.list")} className="flex min-w-0 flex-1 gap-1">
        {list.map((x) => (
          // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={x.id === value}
            onClick={() => onPick(x.id)}
            className={cn(
              "t-label-lg h-8 min-w-0 flex-1 truncate rounded-sm px-3 transition-state touch:h-10",
              x.id === value
                ? "bg-surface-high text-on-surface"
                : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            {x.name}
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={readOnly}
        onClick={onAdd}
        className="t-label-lg h-8 shrink-0 rounded-sm px-3 text-on-surface-variant transition-state hover:text-on-surface disabled:opacity-50 touch:h-10"
      >
        {t("template.add")}
      </button>
    </div>
  );
}

function Tiles({ template, onEdit }: { template: DayTemplateView; onEdit(): void }) {
  const { t } = useI18n();
  const morning = minutesOf(template.wakeTime) + template.morningOffsetMin;
  const hh = (m: number) =>
    `${String(Math.floor((m % 1440) / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const tiles = [
    [t("template.wake"), template.wakeTime],
    [t("template.morning"), hh(morning)],
    [t("template.sleep"), template.sleepTime],
  ] as const;
  return (
    <div className="grid grid-cols-3 gap-2">
      {tiles.map(([label, value]) => (
        <button
          key={label}
          type="button"
          onClick={onEdit}
          className="flex flex-col items-start gap-0.5 rounded-2xl bg-surface px-3.5 py-2.5 text-left transition-state hover:bg-surface-high"
        >
          <span className="t-caption text-on-surface-muted">{label}</span>
          <span className="t-big tabular-nums">{value}</span>
        </button>
      ))}
    </div>
  );
}

function useBlockNote() {
  const { t, locale } = useI18n();
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
  const names = new Map(projects.data?.map((p) => [p.id, p.name]));
  return (b: DayBlock, template: DayTemplateView) => {
    const parts = [`${b.start}–${b.end}`];
    if (TASK_KINDS.includes(b.kind) && b.kind !== "commute") {
      const on =
        b.nudge ??
        (b.kind === "focus" ||
          (b.kind === "work" && template.nudge.workBlocks) ||
          (b.kind === "free" && template.nudge.freeBlocks));
      parts.push(on ? t("plan.nudges") : t("template.noNudges"));
    }
    if (b.kind === "sleep") parts.push(t("plan.quiet"));
    if (b.days?.length) parts.push(t("template.onlyDays", { days: daysLabel(b.days, locale) }));
    const ps = (b.projectIds ?? []).map((id) => names.get(id)).filter(Boolean);
    if (ps.length) parts.push(ps.join(", "));
    return parts.join(" · ");
  };
}

const titleOf = (b: DayBlock, t: ReturnType<typeof useI18n>["t"]) => b.label ?? t(`kind.${b.kind}`);

/** Телефон: таймлайн блоків шаблону; перетин — червоний контур обох і текст. */
function TemplateTimeline({
  template,
  onPick,
}: {
  template: DayTemplateView;
  onPick(b: DayBlock): void;
}) {
  const { t } = useI18n();
  const note = useBlockNote();
  const clash = overlappingBlocks(template.blocks, template.weekdays);
  const blocks = [...template.blocks].sort(
    (a, b) =>
      ((minutesOf(a.start) - minutesOf(template.wakeTime) + 1440) % 1440) -
      ((minutesOf(b.start) - minutesOf(template.wakeTime) + 1440) % 1440),
  );
  if (blocks.length === 0) {
    return <p className="t-body text-on-surface-muted">{t("template.noBlocks")}</p>;
  }
  return (
    <ul aria-label={t("template.blocks")} className="flex flex-col gap-2">
      {clash.size > 0 && (
        <li role="alert" className="t-meta text-danger">
          {t("template.overlap")}
        </li>
      )}
      {blocks.map((b) => (
        <li key={b.id} className="flex gap-3">
          <span className="t-meta w-11 shrink-0 pt-3 font-mono text-on-surface-muted tabular-nums">
            {b.start}
          </span>
          <button
            type="button"
            onClick={() => onPick(b)}
            className={cn("min-w-0 flex-1 rounded-2xl text-left", clash.has(b.id) && "ring-danger")}
          >
            <BlockCard
              block={{ ...b, nudge: false, source: "template" }}
              title={titleOf(b, t)}
              sub={note(b, template)}
            />
          </button>
        </li>
      ))}
    </ul>
  );
}

const GRID_FROM = 6 * 60;
const GRID_TO = 24 * 60;

/** ПК: тиждень у 7 колонках (блоки з шаблонів своїх днів) з масштабом часу. */
function WeekGrid({
  templates,
  selected,
  onPick,
}: {
  templates: DayTemplateView[];
  selected: string | null;
  onPick(template: DayTemplateView, block: DayBlock): void;
}) {
  const { t, locale } = useI18n();
  const today = isoWeekday(todayLocal());
  const span = GRID_TO - GRID_FROM;
  const hours = Array.from(
    { length: (GRID_TO - GRID_FROM) / 120 + 1 },
    (_, i) => GRID_FROM + i * 120,
  );
  return (
    <div className="grid grid-cols-[var(--s-12)_repeat(7,minmax(0,1fr))] gap-1.5">
      <span />
      {WEEK.map((d) => {
        const tpl = templates.find((x) => x.weekdays.includes(d));
        return (
          <div key={d} className="flex flex-col items-center pb-1">
            <span className={cn("t-label", d === today ? "text-accent" : "text-on-surface")}>
              {weekdayLabel(d, locale)}
            </span>
            <span className="t-caption truncate text-on-surface-muted">
              {tpl?.name ?? t("template.none")}
            </span>
          </div>
        );
      })}
      <div className="relative h-[calc(var(--s-12)*15)]">
        {hours.map((m) => (
          <span
            key={m}
            className="t-caption absolute right-1 -translate-y-1/2 font-mono text-on-surface-muted tabular-nums"
            style={{ top: `${((m - GRID_FROM) / span) * 100}%` }}
          >
            {String(Math.floor(m / 60) % 24).padStart(2, "0")}:00
          </span>
        ))}
      </div>
      {WEEK.map((d) => {
        const tpl = templates.find((x) => x.weekdays.includes(d));
        const blocks = (tpl?.blocks ?? []).filter((b) => !b.days || b.days.includes(d));
        const clash = tpl ? overlappingBlocks(blocks, [d]) : new Set<string>();
        return (
          <section
            key={d}
            className="relative h-[calc(var(--s-12)*15)] rounded-xl bg-surface-lowest"
            aria-label={weekdayLabel(d, locale)}
          >
            {tpl &&
              blocks.flatMap((b) => {
                const s = minutesOf(b.start);
                const e = minutesOf(b.end);
                const parts: [number, number][] =
                  e > s
                    ? [[s, e]]
                    : [
                        [s, GRID_TO],
                        [0, e],
                      ];
                return parts
                  .map(([ps, pe]) => [Math.max(ps, GRID_FROM), Math.min(pe, GRID_TO)] as const)
                  .filter(([ps, pe]) => pe > ps)
                  .map(([ps, pe]) => (
                    <button
                      key={`${b.id}-${ps}`}
                      type="button"
                      title={`${titleOf(b, t)} · ${b.start}–${b.end}`}
                      onClick={() => onPick(tpl, b)}
                      className={cn(
                        "absolute inset-x-0.5 flex items-start gap-1 overflow-hidden rounded-md px-1.5 py-0.5 text-left transition-state hover:brightness-125",
                        kindTone(b.kind),
                        selected === b.id && "ring-accent",
                        clash.has(b.id) && "ring-danger",
                      )}
                      style={{
                        top: `${((ps - GRID_FROM) / span) * 100}%`,
                        height: `${((pe - ps) / span) * 100}%`,
                      }}
                    >
                      <Icon name={KIND_ICON[b.kind]} size={16} className="mt-0.5 shrink-0" />
                      <span className="t-caption truncate">{titleOf(b, t)}</span>
                    </button>
                  ));
              })}
          </section>
        );
      })}
    </div>
  );
}

function kindTone(kind: BlockKind): string {
  switch (kind) {
    case "focus":
      return "bg-accent-container text-accent";
    case "gym":
      return "bg-sport-soft text-sport";
    case "sleep":
      return "bg-hatch text-on-surface-muted";
    case "work":
    case "free":
      return "bg-surface-high text-on-surface";
    default:
      return "bg-surface text-on-surface-variant";
  }
}

/** Шторка / панель блоку: вид, час, назва, проєкти, підказки, дні, «У шаблоні / Лише сьогодні». */
function BlockEditor({
  template,
  block,
  plan,
  onDone,
}: {
  template: DayTemplateView;
  block: DayBlock | null;
  plan: DayPlanResult | null;
  onDone(): void;
}) {
  const { t, locale } = useI18n();
  const ids = useId();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", {});
  const today = todayLocal();
  const canToday =
    plan !== null &&
    plan.templateId === template.id &&
    template.weekdays.includes(isoWeekday(today));
  const [kind, setKind] = useState<BlockKind>(block?.kind ?? "focus");
  const [start, setStart] = useState(block?.start ?? "18:00");
  const [end, setEnd] = useState(block?.end ?? "19:00");
  const [label, setLabel] = useState(block?.label ?? "");
  const [projectIds, setProjectIds] = useState<string[]>(block?.projectIds ?? []);
  const defaultNudge =
    kind === "focus" ||
    (kind === "work" && template.nudge.workBlocks) ||
    (kind === "free" && template.nudge.freeBlocks);
  const [nudge, setNudge] = useState<boolean | null>(block?.nudge ?? null);
  const [days, setDays] = useState<number[]>(block?.days ?? []);
  const [scope, setScope] = useState<"template" | "today">("template");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const taskKind = TASK_KINDS.includes(kind);
  const nudgeOn = nudge ?? defaultNudge;
  const draft: DayBlock = {
    id: block?.id ?? "new-block",
    kind,
    start,
    end,
    ...(label.trim() ? { label: label.trim() } : {}),
    ...(taskKind && projectIds.length ? { projectIds } : {}),
    ...(taskKind && kind !== "commute" && nudge !== null ? { nudge } : {}),
    ...(scope === "template" && days.length && days.length < 7 ? { days } : {}),
  };
  const dayBlocks = plan ? dayBlocksOf(plan) : [];
  const clash =
    scope === "today"
      ? overlappingBlocks(editBlocks(dayBlocks, draft, "save"), []).has(draft.id)
      : overlappingBlocks(editBlocks(template.blocks, draft, "save"), template.weekdays).has(
          draft.id,
        );
  const badTime = blockTimeProblem(draft);
  const invalid = clash || badTime || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      agent.notice(done);
      onDone();
    } catch (e) {
      console.error("workspace: saving the day block failed", e);
      setError(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
      setBusy(false);
    }
  };
  const stripId = ({ id: _id, ...rest }: DayBlock) => rest;
  const save = () =>
    run(
      async () => {
        if (scope === "today") {
          const next = block
            ? editBlocks(dayBlocks, draft, "save")
            : [...dayBlocks, stripId(draft)];
          await mutate("ws.day.blocks.set", { date: today, blocks: next });
          return;
        }
        if (!block) {
          await mutate("ws.day.template.block.add", {
            templateId: template.id,
            block: stripId(draft),
          });
          return;
        }
        await mutate("ws.day.template.block.update", {
          templateId: template.id,
          blockId: block.id,
          kind,
          start,
          end,
          label: draft.label ?? null,
          projectIds: draft.projectIds ?? null,
          nudge: draft.nudge ?? null,
          days: draft.days ?? null,
        });
      },
      scope === "today" ? t("template.savedToday") : t("template.saved"),
    );
  const remove = () =>
    run(async () => {
      if (!block) return;
      if (scope === "today") {
        await mutate("ws.day.blocks.set", {
          date: today,
          blocks: editBlocks(dayBlocks, draft, "delete"),
        });
        return;
      }
      await mutate("ws.day.template.block.delete", { templateId: template.id, blockId: block.id });
    }, t("template.deleted"));

  const chip = (on: boolean) =>
    cn(
      "t-label inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 transition-state touch:h-11",
      on ? "bg-on-surface text-bg" : "bg-bg text-on-surface hover:bg-surface-high",
    );
  return (
    <form
      className="flex flex-col gap-4 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) void save();
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="t-section pb-2 text-on-surface-muted">{t("template.kind")}</legend>
        <div className="flex flex-wrap gap-2">
          {KIND_ORDER.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={chip(kind === k)}
            >
              <Icon name={KIND_ICON[k]} size={16} />
              {t(`kind.${k}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="t-section pb-2 text-on-surface-muted">{t("template.time")}</legend>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="time"
            value={start}
            aria-label={t("template.start")}
            onChange={(e) => setStart(e.target.value)}
            className={cn(
              "t-body h-12 rounded-xl bg-bg px-4 tabular-nums outline-none focus:ring-accent",
              (clash || badTime) && "ring-danger",
            )}
          />
          <input
            type="time"
            value={end}
            aria-label={t("template.end")}
            onChange={(e) => setEnd(e.target.value)}
            className={cn(
              "t-body h-12 rounded-xl bg-bg px-4 tabular-nums outline-none focus:ring-accent",
              (clash || badTime) && "ring-danger",
            )}
          />
        </div>
        {clash && (
          <p role="alert" className="t-meta text-danger">
            {t("template.overlap")}
          </p>
        )}
        {badTime && !clash && (
          <p role="alert" className="t-meta text-danger">
            {t("template.badTime")}
          </p>
        )}
      </fieldset>
      <label htmlFor={`${ids}-label`} className="flex flex-col gap-2">
        <span className="t-section text-on-surface-muted">{t("template.label")}</span>
        <input
          id={`${ids}-label`}
          value={label}
          maxLength={80}
          placeholder={t(`kind.${kind}`)}
          onChange={(e) => setLabel(e.target.value)}
          className="t-body h-12 rounded-xl bg-bg px-4 outline-none placeholder:text-on-surface-muted focus:ring-accent"
        />
      </label>
      {taskKind && (
        <fieldset className="flex flex-col gap-2">
          <legend className="t-section pb-2 text-on-surface-muted">{t("template.projects")}</legend>
          <div className="flex flex-wrap gap-2">
            {(projects.data ?? [])
              .filter((p) => p.status === "active" || projectIds.includes(p.id))
              .map((p) => {
                const on = projectIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setProjectIds(
                        on ? projectIds.filter((x) => x !== p.id) : [...projectIds, p.id],
                      )
                    }
                    className={cn(
                      "t-label inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 transition-state touch:h-11",
                      on ? "bg-accent-container text-accent" : "bg-bg hover:bg-surface-high",
                    )}
                  >
                    {on && <Icon name="check" size={16} />}
                    {p.name}
                  </button>
                );
              })}
          </div>
          <p className="t-caption text-on-surface-muted">{t("template.projectsHint")}</p>
        </fieldset>
      )}
      {taskKind && kind !== "commute" && (
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
          <span className="flex flex-col">
            <span className="t-body">{t("template.nudge")}</span>
            <span className="t-caption text-on-surface-muted">
              {t("template.nudgeHint", { min: template.nudge.cooldownMin })}
            </span>
          </span>
          <input
            type="checkbox"
            checked={nudgeOn}
            onChange={(e) => setNudge(e.target.checked)}
            className="h-5 w-5 shrink-0 accent-accent"
          />
        </label>
      )}
      {scope === "template" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="t-section pb-2 text-on-surface-muted">{t("template.days")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {template.weekdays.map((d) => {
              const on = days.length === 0 || days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    const all = days.length ? days : template.weekdays;
                    const next = on
                      ? all.filter((x) => x !== d)
                      : [...all, d].sort((a, b) => a - b);
                    setDays(next.length === template.weekdays.length ? [] : next);
                  }}
                  className={cn(chip(on), "min-w-11 justify-center px-2")}
                >
                  {weekdayLabel(d, locale)}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      {canToday && (
        <fieldset className="flex flex-col gap-2">
          <legend className="t-section pb-2 text-on-surface-muted">{t("template.apply")}</legend>
          <div
            role="radiogroup"
            aria-label={t("template.apply")}
            className="grid grid-cols-2 gap-1 rounded-xl bg-bg p-1"
          >
            {(["template", "today"] as const).map((s) => (
              // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={scope === s}
                onClick={() => setScope(s)}
                className={cn(
                  "t-label h-10 truncate rounded-lg px-2 transition-state touch:h-11",
                  scope === s
                    ? "bg-on-surface text-bg"
                    : "text-on-surface-variant hover:text-on-surface",
                )}
              >
                {s === "template"
                  ? t("template.inTemplate", { name: template.name })
                  : t("template.onlyToday")}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {error && (
        <p role="alert" className="t-meta text-danger">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {block ? (
          <ActionButton
            tone="outline"
            size="lg"
            disabled={busy || readOnly}
            onClick={() => void remove()}
          >
            {t("template.delete")}
          </ActionButton>
        ) : (
          <ActionButton tone="outline" size="lg" onClick={onDone}>
            {t("common.cancel")}
          </ActionButton>
        )}
        <ActionButton type="submit" tone="accent" size="lg" disabled={busy || readOnly || invalid}>
          {t("common.save")}
        </ActionButton>
      </div>
    </form>
  );
}

/** Шторка шаблону: назва, дні тижня, підйом, ранковий план, відбій; видалення. */
function TemplateEditor({
  template,
  onDone,
}: {
  template: DayTemplateView | null;
  onDone(id: string | null): void;
}) {
  const { t, locale } = useI18n();
  const ids = useId();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const [name, setName] = useState(template?.name ?? "");
  const [weekdays, setWeekdays] = useState<number[]>(template?.weekdays ?? []);
  const [wake, setWake] = useState(template?.wakeTime ?? "08:00");
  const [offset, setOffset] = useState(String(template?.morningOffsetMin ?? 10));
  const [sleep, setSleep] = useState(template?.sleepTime ?? "23:30");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const offsetMin = Number(offset);
  const invalid = !name.trim() || !Number.isInteger(offsetMin) || offsetMin < 0 || offsetMin > 180;

  const fail = (e: unknown) => {
    if (e instanceof WorkspaceError && e.code === "template_overlap") {
      console.warn(`workspace: ${e.message}`);
      setError(t("template.daysTaken"));
    } else {
      console.error("workspace: saving the day template failed", e);
      setError(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
    }
    setBusy(false);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await mutate<DayTemplateView>("ws.day.template.set", {
        ...(template ? { id: template.id } : {}),
        name: name.trim(),
        weekdays,
        wakeTime: wake,
        sleepTime: sleep,
        morningOffsetMin: offsetMin,
      });
      agent.notice(t("template.saved"));
      onDone(out.id);
    } catch (e) {
      fail(e);
    }
  };
  const remove = async () => {
    if (!template) return;
    setBusy(true);
    try {
      await mutate("ws.day.template.delete", { id: template.id });
      agent.notice(t("template.deletedTemplate", { name: template.name }));
      onDone(null);
    } catch (e) {
      fail(e);
    }
  };
  const field = "t-body h-12 rounded-xl bg-bg px-4 tabular-nums outline-none focus:ring-accent";
  return (
    <form
      className="flex flex-col gap-4 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) void save();
      }}
    >
      <label htmlFor={`${ids}-name`} className="flex flex-col gap-2">
        <span className="t-section text-on-surface-muted">{t("template.name")}</span>
        <input
          id={`${ids}-name`}
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          className={field}
        />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="t-section pb-2 text-on-surface-muted">{t("template.weekdays")}</legend>
        <div className="flex flex-wrap gap-1.5">
          {WEEK.map((d) => {
            const on = weekdays.includes(d);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setWeekdays(
                    on ? weekdays.filter((x) => x !== d) : [...weekdays, d].sort((a, b) => a - b),
                  )
                }
                className={cn(
                  "t-label h-9 min-w-11 rounded-full px-2 transition-state touch:h-11",
                  on ? "bg-on-surface text-bg" : "bg-bg hover:bg-surface-high",
                )}
              >
                {weekdayLabel(d, locale)}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="t-caption text-on-surface-muted">{t("template.wake")}</span>
          <input
            type="time"
            value={wake}
            onChange={(e) => setWake(e.target.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="t-caption text-on-surface-muted">{t("template.morningOffset")}</span>
          <input
            inputMode="numeric"
            value={offset}
            onChange={(e) => setOffset(e.target.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="t-caption text-on-surface-muted">{t("template.sleep")}</span>
          <input
            type="time"
            value={sleep}
            onChange={(e) => setSleep(e.target.value)}
            className={field}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="t-meta text-danger">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {template ? (
          <ActionButton
            tone="outline"
            size="lg"
            disabled={busy || readOnly}
            onClick={() => void remove()}
          >
            {t("template.deleteTemplate")}
          </ActionButton>
        ) : (
          <ActionButton tone="outline" size="lg" onClick={() => onDone(null)}>
            {t("common.cancel")}
          </ActionButton>
        )}
        <ActionButton type="submit" tone="accent" size="lg" disabled={busy || readOnly || invalid}>
          {t("common.save")}
        </ActionButton>
      </div>
    </form>
  );
}
