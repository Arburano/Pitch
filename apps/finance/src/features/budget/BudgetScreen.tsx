import {
  type BudgetHistory,
  type BudgetMonth,
  type CategoryRef,
  daysInMonth,
} from "@study/finance-module";
import {
  Button,
  cn,
  EmptyState,
  IconButton,
  ScreenShell,
  SegmentedControl,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useState } from "react";
import { type BudgetView, go, href, type OpsFilter } from "../../app/route";
import { useI18n } from "../../i18n";
import { Donut, MultiLine, RingProgress } from "../../shared/analyticsCharts";
import { CategoryMark } from "../../shared/CategoryMark";
import { catBg, catVar } from "../../shared/category";
import { useCommand } from "../../shared/data";
import {
  bpPercent,
  dayShort,
  money,
  monthShort,
  monthTitle,
  todayLocal,
  wholeMoney,
} from "../../shared/format";
import { NO_CATEGORY, withPeriod } from "../../shared/ops";
import { ErrorCard, MonthSwitcher, Section } from "../../shared/ui";
import { BudgetSheet } from "./BudgetSheet";

const catLabel = (c: CategoryRef, none: string) => c.name ?? none;

export function BudgetScreen({ view }: { view: BudgetView }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const thisMonth = todayLocal().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [sheet, setSheet] = useState(false);
  const expanded = layout === "expanded";
  const compact = layout === "compact";

  const configure = (
    <IconButton icon="tune" label={t("budget.configure")} onClick={() => setSheet(true)} />
  );
  const switcher = (
    <MonthSwitcher
      month={month}
      onChange={setMonth}
      max={thisMonth}
      className={compact ? "w-full justify-between" : undefined}
    />
  );
  const tabs = (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 pb-2",
        compact ? "flex-col items-stretch px-4" : "justify-between px-6",
      )}
    >
      {!expanded && (
        <SegmentedControl
          label={t("budget.view")}
          value={view}
          onChange={(v) => go({ tab: "budget", view: v })}
          options={[
            { value: "month", label: t("budget.month") },
            { value: "history", label: t("budget.history") },
          ]}
          block={compact}
        />
      )}
      {(view === "month" || expanded) && switcher}
    </div>
  );
  const openPeriod = (m: string) => {
    setMonth(m);
    go({ tab: "budget", view: "month" });
  };

  let body: ReactNode;
  if (expanded) {
    body = (
      <div className="flex flex-col gap-6">
        <section className="rounded-xl bg-surface p-5">
          <MonthPanel month={month} onConfigure={() => setSheet(true)} layout="three" />
        </section>
        <section className="flex flex-col gap-4 rounded-xl bg-surface p-5">
          <h2 className="t-title-md">{t("budget.history.title")}</h2>
          <HistoryPanel month={thisMonth} onOpen={setMonth} wide />
        </section>
      </div>
    );
  } else if (view === "month") {
    body = (
      <MonthPanel
        month={month}
        onConfigure={() => setSheet(true)}
        layout={compact ? "stack" : "two"}
      />
    );
  } else {
    body = <HistoryPanel month={thisMonth} onOpen={openPeriod} wide={!compact} />;
  }

  return (
    <>
      <ScreenShell
        header={{ title: t("budget.title"), large: true, actions: configure, tabs }}
        primary={body}
      />
      <BudgetSheet open={sheet} month={month} onClose={() => setSheet(false)} />
    </>
  );
}

// ── Бюджет місяця ────────────────────────────────────────────────────────

function PaceBar({ b }: { b: BudgetMonth }) {
  const { t, locale } = useI18n();
  const fill = Math.min(100, (b.spentBp ?? 0) / 100);
  const today = b.todayBp / 100;
  const current = b.daysLeft > 0 && b.daysLeft < b.daysInMonth;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative pt-6">
        {current && (
          <span
            className="absolute top-0 -translate-x-1/2 t-label-sm whitespace-nowrap normal-case text-on-surface"
            style={{ left: `${today}%` }}
          >
            {t("day.today")}
          </span>
        )}
        <div
          role="progressbar"
          aria-label={t("budget.spent")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fill)}
          className="relative h-2.5 overflow-hidden rounded-full bg-surface-high"
        >
          <div
            className={cn("h-full rounded-full", b.over ? "bg-danger" : "bg-on-surface")}
            style={{ width: `${fill}%` }}
          />
        </div>
        {current && (
          <span
            aria-hidden
            className="absolute bottom-[-3px] h-4 w-0.5 -translate-x-1/2 rounded-full bg-on-surface-variant"
            style={{ left: `${today}%` }}
          />
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2 t-body-md text-on-surface-muted">
        <span>{dayShort(`${b.month}-01`, locale)}</span>
        {b.aheadOfPace && <span className="text-danger">{t("budget.ahead")}</span>}
        <span>{dayShort(`${b.month}-${daysInMonth(b.month)}`, locale)}</span>
      </div>
    </div>
  );
}

function MonthPanel({
  month,
  onConfigure,
  layout,
}: {
  month: string;
  onConfigure(): void;
  layout: "stack" | "two" | "three";
}) {
  const { t, locale } = useI18n();
  const q = useCommand<BudgetMonth>("finance.budget.month", { month });
  if (q.status === "error") {
    return <ErrorCard title={t("budget.error")} message={q.message} onRetry={q.retry} />;
  }
  if (!q.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-12 w-56" />
        <Skeleton className="h-3" />
        <Skeleton className="mx-auto size-48 rounded-full" />
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    );
  }
  const b = q.data;
  const base = b.baseCurrency;
  const none = t("ops.noCategory");
  if (b.limitMinor === null) {
    return (
      <EmptyState
        icon="savings"
        title={t("budget.empty.title")}
        description={t("budget.empty.description", { spent: money(b.spentMinor, base) })}
        action={
          <Button variant="secondary" icon="add" onClick={onConfigure}>
            {t("budget.empty.action")}
          </Button>
        }
      />
    );
  }
  const left = b.leftMinor ?? 0;
  const head = (
    <div className="flex flex-col gap-1">
      <p className="t-body-md text-on-surface-muted">
        {b.over
          ? t("budget.over.of", { limit: money(b.limitMinor, base) })
          : t("budget.left.of", { limit: money(b.limitMinor, base) })}
      </p>
      <p className={cn("t-amount-hero", b.over && "text-danger")}>{money(Math.abs(left), base)}</p>
      {b.daysLeft > 0 && !b.over && b.perDayMinor !== null && (
        <p className="t-body-md text-on-surface-muted">
          <span className="text-on-surface tabular-nums">≈ {wholeMoney(b.perDayMinor, base)}</span>{" "}
          {t("budget.perDay")} · {t("budget.daysLeft", { count: b.daysLeft })}
        </p>
      )}
      {b.inheritedFrom && (
        <p className="t-body-md text-on-surface-muted">
          {t("budget.inherited", { month: monthTitle(b.inheritedFrom, locale) })}
        </p>
      )}
    </div>
  );
  const ringTotal = Math.max(b.limitMinor, b.spentMinor);
  const donut = (
    <Donut
      size={layout === "stack" ? 200 : 220}
      rings={[
        {
          width: 16,
          total: ringTotal,
          segments: b.categories
            .filter((c) => c.spentMinor > 0)
            .map((c) => ({
              key: c.categoryId ?? "none",
              value: c.spentMinor,
              color: catVar(c.colorSlot),
            })),
        },
      ]}
      center={
        <>
          <span className="t-label-sm text-on-surface-muted">{t("budget.spent")}</span>
          <span className={cn("t-amount tabular-nums", b.over && "text-danger")}>
            {bpPercent(b.spentBp ?? 0)}
          </span>
        </>
      }
      caption={t("budget.categories")}
      head={[t("chart.category"), t("chart.amount")]}
      rows={b.categories.map((c) => [catLabel(c, none), money(c.spentMinor, base)])}
    />
  );
  const rows = (
    <Section title={t("budget.categories")}>
      <ul className="flex flex-col">
        {b.categories.map((c) => (
          <li key={c.categoryId ?? "none"}>
            <a
              href={href({
                tab: "operations",
                kind: "expense",
                filter: withPeriod<OpsFilter>(
                  { category: c.categoryId ?? NO_CATEGORY },
                  { type: "month", month },
                  todayLocal().slice(0, 7),
                ),
              })}
              className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2.5 transition-state hover:bg-surface-high"
            >
              <CategoryMark slot={c.colorSlot} icon={c.icon} />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="t-label-lg truncate">{catLabel(c, none)}</span>
                  <span className="t-label-lg tabular-nums">
                    {money(c.spentMinor, base)}
                    {c.limitMinor !== null && (
                      <span className="text-on-surface-muted"> / {money(c.limitMinor, base)}</span>
                    )}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-high">
                  <div
                    className={cn("h-full rounded-full", c.over ? "bg-danger" : catBg(c.colorSlot))}
                    style={{
                      // Без ліміту — лише доріжка: смуга показує частку ліміту, а не суму.
                      width: `${c.spentBp === null ? 0 : Math.min(100, c.spentBp / 100)}%`,
                    }}
                  />
                </div>
                <div className="flex justify-between gap-2 t-body-md text-on-surface-muted">
                  <span>{t("overview.ops", { count: c.count })}</span>
                  <span className={cn("tabular-nums", c.over && "text-danger")}>
                    {c.leftMinor === null
                      ? t("budget.noLimit")
                      : c.over
                        ? t("budget.cat.over", { amount: money(-c.leftMinor, base) })
                        : t("budget.cat.left", { amount: money(c.leftMinor, base) })}
                  </span>
                </div>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
  if (layout === "three") {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.2fr)] items-start gap-8">
        <div className="flex flex-col gap-6">
          {head}
          <PaceBar b={b} />
        </div>
        {donut}
        {rows}
      </div>
    );
  }
  if (layout === "two") {
    return (
      <div className="grid grid-cols-2 items-start gap-6">
        <div className="flex flex-col gap-6">
          {head}
          <PaceBar b={b} />
          {donut}
        </div>
        {rows}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {head}
      <PaceBar b={b} />
      {donut}
      {rows}
    </div>
  );
}

// ── Історія бюджетів ─────────────────────────────────────────────────────

function HistoryPanel({
  month,
  onOpen,
  wide,
}: {
  month: string;
  onOpen(month: string): void;
  wide?: boolean;
}) {
  const { t, locale } = useI18n();
  const q = useCommand<BudgetHistory>("finance.budget.history", { months: 6, month });
  if (q.status === "error") {
    return <ErrorCard title={t("budget.error")} message={q.message} onRetry={q.retry} />;
  }
  if (!q.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-12 w-48" />
        <Skeleton className="h-44" />
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  const h = q.data;
  const base = h.baseCurrency;
  const none = t("ops.noCategory");
  const past = h.months.filter((m) => m.complete).reverse();
  if (past.length === 0) {
    return <EmptyState icon="history" title={t("budget.history.empty")} />;
  }
  const head = (
    <div className="flex flex-col gap-1">
      <p className="t-body-md text-on-surface-muted">{t("budget.average")}</p>
      <p className="t-amount">{money(h.averageSpentMinor, base)}</p>
      <p className="t-body-md text-on-surface-muted">
        {t("budget.average.sub", { count: past.length })}
        {h.limitMinor !== null && ` · ${t("budget.limit", { limit: money(h.limitMinor, base) })}`}
      </p>
    </div>
  );
  const chart = (
    <>
      <MultiLine
        series={h.top.map((c, i) => ({
          key: c.categoryId ?? "none",
          label: catLabel(c, none),
          color: catVar(c.colorSlot),
          values: h.months.map((m) => m.categories[i]?.spentMinor ?? 0),
        }))}
        labels={h.months.map((m) => monthShort(m.month, locale))}
        currency={base}
        caption={t("budget.history.chart")}
        format={(v) => money(v, base)}
      />
      <ul className="flex flex-wrap gap-x-5 gap-y-1">
        {h.top.map((c) => (
          <li key={c.categoryId ?? "none"} className="flex items-center gap-2 t-body-md">
            <span
              className="inline-block h-0.5 w-3 rounded-full"
              style={{ background: catVar(c.colorSlot) }}
            />
            {catLabel(c, none)}
          </li>
        ))}
      </ul>
    </>
  );
  const periods = (
    <Section title={t("budget.periods")}>
      <ul className="flex flex-col">
        {past.map((m) => (
          <li key={m.month}>
            <button
              type="button"
              onClick={() => onOpen(m.month)}
              className="-mx-2 flex w-[calc(100%+var(--s-4))] items-center gap-3 rounded-md px-2 py-2 text-left transition-state hover:bg-surface-high"
            >
              {m.pctBp === null ? (
                <span className="flex size-11 items-center justify-center rounded-full bg-surface-high t-label-sm text-on-surface-muted">
                  —
                </span>
              ) : (
                <RingProgress bp={m.pctBp} />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="t-label-lg first-letter:uppercase">
                  {monthTitle(m.month, locale)}
                </span>
                <span className="t-body-md tabular-nums text-on-surface-muted">
                  {m.limitMinor === null
                    ? money(m.spentMinor, base)
                    : t("budget.of", {
                        spent: money(m.spentMinor, base),
                        limit: money(m.limitMinor, base),
                      })}
                </span>
              </span>
              {m.limitMinor !== null && (
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 t-label-sm normal-case",
                    m.over
                      ? "bg-surface-high text-danger"
                      : "bg-surface-high text-on-surface-variant",
                  )}
                >
                  {m.over ? t("budget.badge.over") : t("budget.badge.ok")}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
  if (wide) {
    return (
      <div className="grid grid-cols-2 items-start gap-6">
        <div className="flex flex-col gap-4">
          {head}
          {chart}
        </div>
        {periods}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {head}
      {chart}
      {periods}
    </div>
  );
}
