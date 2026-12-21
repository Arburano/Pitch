import {
  type AccountWithBalance,
  type CategoryRef,
  type DynamicsRange,
  type DynamicsResult,
  daysInMonth,
  type StructureResult,
  type SummaryResult,
} from "@study/finance-module";
import {
  Chip,
  cn,
  EmptyState,
  Icon,
  IconButton,
  ScreenShell,
  SegmentedControl,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useState } from "react";
import {
  type AnalyticsFilter,
  type AnalyticsView,
  go,
  href,
  type OpsFilter,
  replaceRoute,
} from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import {
  Donut,
  MonthBars,
  MultiLine,
  type Segment,
  Sparkline,
  StackedBars,
} from "../../shared/analyticsCharts";
import { CategoryMark } from "../../shared/CategoryMark";
import { catVar } from "../../shared/category";
import { AreaChart } from "../../shared/charts";
import { useCommand } from "../../shared/data";
import { FilterSheet } from "../../shared/FilterSheet";
import {
  bpPercent,
  dayShort,
  expenseMoney,
  money,
  monthGenitive,
  monthShort,
  monthTitle,
  percent,
  todayLocal,
} from "../../shared/format";
import {
  NO_CATEGORY,
  ownKey,
  type Period,
  periodInput,
  periodLabel,
  periodOf,
  withPeriod,
} from "../../shared/ops";
import { ErrorCard, FilterTag, MonthSwitcher, Section } from "../../shared/ui";

const VIEWS: { value: AnalyticsView; key: MessageKey }[] = [
  { value: "structure", key: "an.structure" },
  { value: "dynamics", key: "an.dynamics" },
  { value: "summary", key: "an.summary" },
];

/** Операції категорії за той самий період і рахунок, що й на екрані. */
const opsHref = (f: AnalyticsFilter | undefined, period: Period, category: string) => {
  const thisMonth = todayLocal().slice(0, 7);
  const filter = withPeriod<OpsFilter>({ account: f?.account, category }, period, thisMonth);
  return href({ tab: "operations", kind: "expense", filter });
};

export function AnalyticsScreen({
  view,
  filter,
}: {
  view: AnalyticsView;
  filter?: AnalyticsFilter;
}) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const thisMonth = todayLocal().slice(0, 7);
  const [sheet, setSheet] = useState(false);
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {
    includeArchived: true,
  });
  const period = periodOf(filter, thisMonth);
  // Динаміка й Підсумок рахуються місяцями: для довільного періоду — місяць його кінця.
  const month =
    period.type === "month"
      ? period.month
      : period.type === "range" && period.to < thisMonth
        ? period.to.slice(0, 7)
        : thisMonth;
  const expanded = layout === "expanded";
  const compact = layout === "compact";
  const apply = (f: AnalyticsFilter) => replaceRoute({ tab: "analytics", view, filter: f });
  const setMonth = (m: string) => apply(withPeriod(filter, { type: "month", month: m }, thisMonth));

  const ranged = period.type === "range";
  const conditions = Number(ranged) + Number(Boolean(filter?.account));
  const switcher =
    ranged && (expanded || view === "structure") ? (
      <FilterTag label={periodLabel(period, locale, "")} onRemove={() => setMonth(thisMonth)} />
    ) : (
      <MonthSwitcher
        month={month}
        onChange={setMonth}
        max={thisMonth}
        className={compact ? "min-w-0 flex-1 justify-between" : undefined}
      />
    );
  const accountTag = filter?.account && (expanded || view !== "summary") && (
    <FilterTag
      label={accounts.data?.find((a) => a.id === filter.account)?.name ?? t("tx.account")}
      onRemove={() => apply({ ...filter, account: undefined })}
    />
  );
  const filterButton = (
    <IconButton
      icon="tune"
      variant={conditions > 0 ? "secondary" : "ghost"}
      label={conditions > 0 ? t("filter.open.count", { count: conditions }) : t("filter.open")}
      onClick={() => setSheet(true)}
      className={conditions > 0 ? "text-accent" : undefined}
    />
  );
  const notes = expanded
    ? [
        ranged ? t("an.scope.period", { month: monthTitle(month, locale) }) : null,
        filter?.account ? t("an.scope.account") : null,
      ]
        .filter(Boolean)
        .join(" ")
    : "";
  const tabs = expanded ? undefined : (
    <div className={cn("flex flex-col gap-2 pb-2", compact ? "px-4" : "px-6")}>
      <SegmentedControl
        label={t("an.view")}
        value={view}
        onChange={(v) => go({ tab: "analytics", view: v, filter })}
        options={VIEWS.map((v) => ({ value: v.value, label: t(v.key) }))}
        block
      />
      {compact && (
        <div className="flex items-center justify-between gap-2">
          {switcher}
          {filterButton}
        </div>
      )}
      {accountTag && <div className="flex">{accountTag}</div>}
    </div>
  );

  let body: ReactNode;
  if (expanded) {
    body = (
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(var(--inspector-w),1fr)] items-start gap-6">
        <Card title={t("an.structure.title")}>
          <StructurePanel period={period} filter={filter} onMonth={setMonth} wide />
        </Card>
        <Card title={t("an.summary")}>
          <SummaryPanel month={month} brief />
        </Card>
        <Card title={t("an.dynamics.title")}>
          <DynamicsPanel month={month} filter={filter} part="chart" />
        </Card>
        <Card title={t("an.grew")}>
          <DynamicsPanel month={month} filter={filter} part="grew" />
        </Card>
      </div>
    );
  } else if (view === "structure") {
    body = <StructurePanel period={period} filter={filter} onMonth={setMonth} wide={!compact} />;
  } else if (view === "dynamics") {
    body = <DynamicsPanel month={month} filter={filter} part="all" wide={!compact} />;
  } else {
    body = <SummaryPanel month={month} wide={!compact} />;
  }

  return (
    <>
      <ScreenShell
        header={{
          title: t("an.title"),
          large: true,
          actions: compact ? undefined : (
            <>
              {expanded && accountTag}
              {switcher}
              {filterButton}
            </>
          ),
          tabs,
        }}
        primary={
          notes ? (
            <div className="flex flex-col gap-4">
              <p className="t-body-md text-on-surface-muted">{notes}</p>
              {body}
            </div>
          ) : (
            body
          )
        }
      />
      <FilterSheet
        open={sheet}
        onClose={() => setSheet(false)}
        value={filter}
        fields={{}}
        onApply={({ from, to, month: m, account }) => apply({ from, to, month: m, account })}
      />
    </>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-xl bg-surface p-5">
      <h2 className="t-title-md">{title}</h2>
      {children}
    </section>
  );
}

/** Рядок-посилання на операції: підсвітка виходить за край тексту, як у журналі. */
const rowLink =
  "-mx-2 flex items-center gap-3 rounded-md px-2 transition-state hover:bg-surface-high";

export const catLabel = (c: CategoryRef, none: string) => c.name ?? none;

// ── Структура ────────────────────────────────────────────────────────────

function StructurePanel({
  period,
  filter,
  onMonth,
  wide,
}: {
  period: Period;
  filter: AnalyticsFilter | undefined;
  onMonth(m: string): void;
  wide?: boolean;
}) {
  const { t, locale } = useI18n();
  const q = useCommand<StructureResult>("finance.analytics.structure", {
    ...periodInput(period),
    ...(filter?.account ? { accountId: filter.account } : {}),
  });
  if (q.status === "error") {
    return <ErrorCard title={t("an.error")} message={q.message} onRetry={q.retry} />;
  }
  if (!q.data) {
    return (
      <div className="flex flex-col items-center gap-4" aria-busy>
        <Skeleton className="size-56 rounded-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }
  const s = q.data;
  const none = t("ops.noCategory");
  const base = s.baseCurrency;
  const bars = (
    <MonthBars
      label={t("an.month.pick")}
      selected={period.type === "month" ? period.month : ""}
      onSelect={onMonth}
      items={s.months.map((m) => ({
        key: m.month,
        label: monthShort(m.month, locale),
        value: m.totalMinor,
        title: `${monthTitle(m.month, locale)}: ${money(m.totalMinor, base)}`,
      }))}
    />
  );
  if (s.totalMinor === 0) {
    return (
      <div className="flex flex-col gap-6">
        <EmptyState
          icon="donut_large"
          title={t(period.type === "month" ? "an.structure.empty" : "an.empty.period")}
        />
        {bars}
      </div>
    );
  }
  const open = (id: string | null) => opsHref(filter, period, id ?? NO_CATEGORY);
  // Перший рядок підкатегорій — власні операції категорії, без решти.
  const openSub = (c: CategoryRef, sub: CategoryRef) =>
    sub.categoryId && sub.categoryId === c.categoryId
      ? opsHref(filter, period, ownKey(sub.categoryId))
      : open(sub.categoryId);
  const outer: Segment[] = s.categories.map((c) => ({
    key: c.categoryId ?? "none",
    value: c.totalMinor,
    color: catVar(c.colorSlot),
    href: open(c.categoryId),
  }));
  const inner: Segment[] = s.categories.flatMap((c) =>
    c.children.length > 0
      ? c.children.map((sub, i) => ({
          key: `${c.categoryId}-${sub.categoryId}`,
          value: sub.totalMinor,
          color: catVar(c.colorSlot),
          opacity: i % 2 === 0 ? 0.9 : 0.55,
          href: openSub(c, sub),
        }))
      : [
          {
            key: `${c.categoryId ?? "none"}-self`,
            value: c.totalMinor,
            color: catVar(c.colorSlot),
            opacity: 0.55,
            href: open(c.categoryId),
          },
        ],
  );
  const donut = (
    <Donut
      size={wide ? 240 : 220}
      rings={[
        { segments: outer, width: 18 },
        { segments: inner, width: 10 },
      ]}
      center={
        <>
          <span className="t-label-sm text-on-surface-muted">{t("an.structure.center")}</span>
          <span className="t-title-lg tabular-nums">{money(s.totalMinor, base)}</span>
        </>
      }
      caption={t("an.structure.title")}
      head={[t("chart.category"), t("chart.amount")]}
      rows={s.categories.map((c) => [catLabel(c, none), money(c.totalMinor, base)])}
    />
  );
  const list = (
    <Section title={t("an.byCategory")}>
      <ul className="flex flex-col">
        {s.categories.map((c) => (
          <li key={c.categoryId ?? "none"} className="flex flex-col">
            <a href={open(c.categoryId)} className={cn(rowLink, "py-2")}>
              <CategoryMark slot={c.colorSlot} icon={c.icon} />
              <span className="t-label-lg min-w-0 flex-1 truncate">{catLabel(c, none)}</span>
              <span className="t-label-lg tabular-nums">{money(c.totalMinor, base)}</span>
              <span className="w-12 text-right t-mono-md text-on-surface-variant">
                {bpPercent(c.shareBp)}
              </span>
              <Icon name="chevron_right" size={18} className="-ml-2 text-on-surface-muted" />
            </a>
            {c.children.length > 0 && (
              <ul className="flex flex-col border-l border-outline-variant pl-4 ml-5">
                {c.children.map((sub) => (
                  <li key={sub.categoryId ?? "none"}>
                    <a
                      href={openSub(c, sub)}
                      className={cn(
                        rowLink,
                        "min-h-8 touch:min-h-11 py-1 t-body-md text-on-surface-variant",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">{catLabel(sub, none)}</span>
                      <span className="tabular-nums">{money(sub.totalMinor, base)}</span>
                      <span className="w-12 text-right t-mono-md">{bpPercent(sub.shareBp)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
  if (wide) {
    return (
      <div className="grid grid-cols-2 items-start gap-6">
        <div className="flex flex-col gap-6">
          {donut}
          {bars}
        </div>
        {list}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {donut}
      {bars}
      {list}
    </div>
  );
}

// ── Динаміка ─────────────────────────────────────────────────────────────

const RANGES: { value: DynamicsRange; key: MessageKey }[] = [
  { value: "3m", key: "an.range.3m" },
  { value: "6m", key: "an.range.6m" },
  { value: "1y", key: "an.range.1y" },
  { value: "all", key: "an.range.all" },
];

function DynamicsPanel({
  month,
  filter,
  part,
  wide,
}: {
  month: string;
  filter: AnalyticsFilter | undefined;
  part: "all" | "chart" | "grew";
  wide?: boolean;
}) {
  const { t, locale } = useI18n();
  const [range, setRange] = useState<DynamicsRange>("6m");
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const q = useCommand<DynamicsResult>("finance.analytics.dynamics", {
    range,
    month,
    ...(filter?.account ? { accountId: filter.account } : {}),
  });
  if (q.status === "error") {
    return <ErrorCard title={t("an.error")} message={q.message} onRetry={q.retry} />;
  }
  const chips = (
    <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0">
      <legend className="sr-only">{t("an.range")}</legend>
      {RANGES.map((r) => (
        <Chip
          key={r.value}
          label={t(r.key)}
          selected={range === r.value}
          onClick={() => setRange(r.value)}
        />
      ))}
    </fieldset>
  );
  if (!q.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        {part !== "grew" && <Skeleton className="h-10 w-48" />}
        {part !== "grew" && <Skeleton className="h-44" />}
        {part !== "chart" && <Skeleton className="h-12" />}
        {part !== "chart" && <Skeleton className="h-12" />}
      </div>
    );
  }
  const d = q.data;
  const none = t("ops.noCategory");
  const base = d.baseCurrency;
  const enough = d.months.length >= 2 && d.totals.some((v) => v > 0);
  const keyOf = (c: CategoryRef) => c.categoryId ?? "none";

  const grew =
    d.grew.length === 0 ? (
      <p className="t-body-md text-on-surface-muted">{t("an.grew.none")}</p>
    ) : (
      <ul className="flex flex-col">
        {d.grew.map((g) => (
          <li key={keyOf(g)}>
            <a
              href={opsHref(filter, { type: "month", month }, g.categoryId ?? NO_CATEGORY)}
              aria-label={t("an.open", { name: catLabel(g, none) })}
              className={cn(rowLink, "py-2")}
            >
              <CategoryMark slot={g.colorSlot} icon={g.icon} />
              <span className="t-label-lg min-w-0 flex-1 truncate">{catLabel(g, none)}</span>
              <Sparkline values={g.points} color={catVar(g.colorSlot)} />
              <span className="min-w-16 whitespace-nowrap text-right t-label-lg tabular-nums text-danger">
                {g.change.pctBp === null ? t("an.grew.new") : `↑ ${percent(g.change)}`}
              </span>
            </a>
          </li>
        ))}
      </ul>
    );
  if (part === "grew") return enough ? grew : <p className="t-body-md">{t("an.dynamics.empty")}</p>;

  const pct = d.change ? percent(d.change) : null;
  const partial = d.compare.uptoDay < daysInMonth(d.compare.month);
  const head = (
    <div className="flex flex-col gap-1">
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="t-amount">{money(d.lastMinor, base)}</span>
        {pct && d.change && (
          <span
            className={cn(
              "t-label-lg tabular-nums",
              d.change.deltaMinor > 0 ? "text-danger" : "text-accent",
            )}
          >
            {d.change.deltaMinor > 0 ? "↑" : "↓"} {pct.replace(/^[+−]/, "")}
          </span>
        )}
      </p>
      <p className="t-body-md text-on-surface-muted">
        {t(partial ? "an.dynamics.vs.upto" : "an.dynamics.vs", {
          month: monthTitle(d.months.at(-1) ?? month, locale, false),
          prev: monthGenitive(d.compare.month, locale),
          day: d.compare.uptoDay,
        })}
      </p>
    </div>
  );
  const visible = d.series.filter((s) => !hidden.has(keyOf(s)));
  const chart = enough ? (
    <MultiLine
      series={visible.map((s) => ({
        key: keyOf(s),
        label: catLabel(s, none),
        color: catVar(s.colorSlot),
        values: s.values,
      }))}
      labels={d.months.map((m) => monthShort(m, locale))}
      currency={base}
      caption={t("an.dynamics.title")}
      format={(v) => money(v, base)}
      height={wide ? 200 : 180}
    />
  ) : (
    <EmptyState icon="show_chart" title={t("an.dynamics.empty")} />
  );
  const legend = (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-1">
      {d.series.map((s) => {
        const off = hidden.has(keyOf(s));
        return (
          <li key={keyOf(s)}>
            <button
              type="button"
              aria-pressed={!off}
              onClick={() =>
                setHidden((h) => {
                  const next = new Set(h);
                  if (off) next.delete(keyOf(s));
                  else next.add(keyOf(s));
                  return next;
                })
              }
              className={cn(
                "flex w-full items-center gap-2 rounded-sm py-1 text-left transition-state",
                off && "opacity-40",
              )}
            >
              <span
                className="inline-block h-0.5 w-3 shrink-0 rounded-full"
                style={{ background: catVar(s.colorSlot) }}
              />
              <span className="t-body-md min-w-0 flex-1 truncate">{catLabel(s, none)}</span>
              <span className="t-label-lg tabular-nums">{money(s.values.at(-1) ?? 0, base)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
  if (part === "chart") {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          {head}
          {chips}
        </div>
        {chart}
        {legend}
      </div>
    );
  }
  if (wide) {
    return (
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start gap-6">
        <div className="flex flex-col gap-4">
          {head}
          {chart}
          {chips}
        </div>
        <div className="flex flex-col gap-4">
          {legend}
          <Section title={t("an.grew")}>{grew}</Section>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {head}
      {chart}
      {chips}
      {legend}
      {enough && <Section title={t("an.grew")}>{grew}</Section>}
    </div>
  );
}

// ── Підсумок ─────────────────────────────────────────────────────────────

function SummaryPanel({ month, brief, wide }: { month: string; brief?: boolean; wide?: boolean }) {
  const { t, locale } = useI18n();
  const [mode, setMode] = useState<"now" | "history">("now");
  const q = useCommand<SummaryResult>("finance.analytics.summary", { month });
  if (q.status === "error") {
    return <ErrorCard title={t("an.error")} message={q.message} onRetry={q.retry} />;
  }
  if (!q.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-12 w-56" />
        <Skeleton className="h-20" />
        <Skeleton className="h-36" />
      </div>
    );
  }
  const s = q.data;
  const base = s.baseCurrency;
  const none = t("ops.noCategory");
  const empty = s.expense.count === 0 && s.income.count === 0 && s.accounts.length === 0;
  const slotOf = (id: string | null) => s.legend.find((c) => c.categoryId === id)?.colorSlot;

  const worth = (
    <div className="flex flex-col gap-1">
      <p className="t-label-sm text-on-surface-muted">{t("an.networth")}</p>
      <p className={brief ? "t-title-lg tabular-nums" : "t-amount"}>
        {money(s.netWorthMinor, base)}
      </p>
      <p className="t-body-md">
        <span className={cn("tabular-nums", s.netMinor < 0 ? "text-danger" : "text-accent")}>
          {money(s.netMinor, base, "always").replace("-", "−")}
        </span>{" "}
        <span className="text-on-surface-muted">
          {t("an.networth.month", { month: monthTitle(month, locale, false) })}
        </span>
      </p>
      {s.unconverted.length > 0 && (
        <p className="t-body-md text-on-surface-muted">
          {t("an.networth.unconverted", { count: s.unconverted.length })}
        </p>
      )}
    </div>
  );
  const cell = (label: string, value: string, tone?: "danger" | "accent") => (
    <div
      className={cn(
        "flex min-w-0 flex-1 gap-1",
        wide
          ? "items-baseline justify-between py-2 first:pt-0 last:pb-0"
          : "flex-col px-3 first:pl-0 last:pr-0",
      )}
    >
      <span className="t-label-sm truncate text-on-surface-muted normal-case">{label}</span>
      <span
        className={cn(
          "t-label-lg truncate tabular-nums",
          tone === "danger" && "text-danger",
          tone === "accent" && "text-accent",
        )}
      >
        {value}
      </span>
    </div>
  );
  const tiles = (
    <div
      className={cn(
        "flex rounded-lg py-3",
        wide ? "flex-col divide-y divide-outline-variant" : "divide-x divide-outline-variant",
        brief ? "px-0" : "bg-surface px-4",
      )}
    >
      {cell(
        t("an.tile.expense", { count: s.expense.count }),
        expenseMoney(s.expense.totalMinor, base),
        "danger",
      )}
      {cell(
        t("an.tile.income", { count: s.income.count }),
        money(s.income.totalMinor, base, "always"),
        "accent",
      )}
      {cell(t("an.tile.diff"), money(s.netMinor, base, "always").replace("-", "−"))}
    </div>
  );
  const days = s.balance.length;
  const balance =
    days > 0 ? (
      <AreaChart
        values={s.balance}
        length={daysInMonth(month)}
        currency={base}
        caption={t("an.balance")}
        label={(i) => dayShort(`${month}-${String(i + 1).padStart(2, "0")}`, locale)}
        format={(v) => money(v, base)}
        head={[t("chart.day"), t("chart.amount")]}
        height={brief ? 120 : 150}
        fromZero={false}
      />
    ) : (
      <p className="t-body-md text-on-surface-muted">{t("an.balance.none")}</p>
    );
  if (brief) {
    return (
      <div className="flex flex-col gap-3">
        {worth}
        {tiles}
        {balance}
      </div>
    );
  }
  const legend = (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {s.legend.map((c) => (
        <li key={c.categoryId ?? "none"} className="flex items-center gap-2 t-body-md">
          <span
            className="inline-block size-2.5 rounded-full"
            style={{ background: catVar(c.colorSlot) }}
          />
          {catLabel(c, none)}
        </li>
      ))}
    </ul>
  );
  const segs = (cats: SummaryResult["weeks"][number]["categories"]) =>
    cats.map((c) => ({
      key: c.categoryId ?? "none",
      value: c.totalMinor,
      color: catVar(slotOf(c.categoryId)),
    }));
  const weeks = (
    <Section title={t("an.weeks")}>
      <StackedBars
        items={s.weeks.map((w) => ({
          key: w.from,
          label: `${Number(w.from.slice(8))}–${Number(w.to.slice(8))}`,
          total: w.totalMinor,
          segments: segs(w.categories),
        }))}
        currency={base}
        caption={t("an.weeks")}
        head={[t("an.week"), t("chart.amount")]}
        format={(v) => money(v, base)}
      />
      {legend}
    </Section>
  );
  const months = (
    <Section title={t("an.months")}>
      <StackedBars
        items={s.months.map((m) => ({
          key: m.from,
          label: monthShort(m.from, locale),
          total: m.totalMinor,
          segments: segs(m.categories),
        }))}
        currency={base}
        caption={t("an.months")}
        head={[t("an.month"), t("chart.amount")]}
        format={(v) => money(v, base)}
        height={190}
      />
      {legend}
    </Section>
  );
  const toggle = (
    <SegmentedControl
      label={t("an.summary.mode")}
      value={mode}
      onChange={setMode}
      options={[
        { value: "now", label: t("an.summary.now") },
        { value: "history", label: t("an.summary.history") },
      ]}
      block
    />
  );
  if (empty) {
    return (
      <div className="flex flex-col gap-6">
        {toggle}
        <EmptyState icon="query_stats" title={t("an.summary.empty")} />
      </div>
    );
  }
  const now = (
    <>
      <Section title={t("an.balance")}>{balance}</Section>
      {weeks}
    </>
  );
  if (wide) {
    return (
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-6">
        <div className="flex flex-col gap-4">
          {toggle}
          {worth}
          {tiles}
        </div>
        <div className="flex flex-col gap-6">{mode === "now" ? now : months}</div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {toggle}
      {worth}
      {tiles}
      {mode === "now" ? now : months}
    </div>
  );
}
