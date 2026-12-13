import {
  type AccountWithBalance,
  type Category,
  daysInMonth,
  type MonthSummary,
  type Tx,
  type TxListResult,
} from "@study/finance-module";
import {
  Button,
  Chip,
  cn,
  EmptyState,
  Icon,
  ScreenShell,
  SegmentedControl,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useState } from "react";
import { go, type Kind } from "../../app/route";
import { useI18n } from "../../i18n";
import { byCategory } from "../../shared/aggregate";
import { CategoryMark } from "../../shared/CategoryMark";
import { cumulative, dailyTotals } from "../../shared/chart";
import { AreaChart, GradientBars } from "../../shared/charts";
import { useCommand } from "../../shared/data";
import {
  changeLine,
  compareParams,
  dayHeading,
  expenseMoney,
  money,
  monthGenitive,
  monthTitle,
  shiftMonth,
  todayLocal,
} from "../../shared/format";
import { ErrorCard, MonthSwitcher, useTxActions } from "../../shared/ui";

export function OperationsScreen({ kind }: { kind: Kind }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const today = todayLocal();
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [filter, setFilter] = useState<string | null>(null);
  const { add } = useTxActions();
  const summary = useCommand<MonthSummary>("finance.summary.month", { month });
  const list = useCommand<TxListResult>("finance.tx.list", { month, kind });
  const prev = useCommand<TxListResult>("finance.tx.list", {
    month: shiftMonth(month, -1),
    kind: "expense",
  });
  const cats = useCommand<Category[]>("finance.category.list", {});
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {
    includeArchived: true,
  });

  const switchKind = (k: Kind) => {
    setFilter(null);
    go({ tab: "operations", kind: k });
  };
  const switchMonth = (m: string) => {
    setFilter(null);
    setMonth(m);
  };

  const controls = (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 pb-2",
        layout === "compact" ? "px-4" : "px-6",
      )}
    >
      <SegmentedControl
        label={t("ops.kind")}
        value={kind}
        onChange={switchKind}
        options={[
          { value: "expense", label: t("ops.expenses") },
          { value: "income", label: t("ops.incomes") },
        ]}
        block={layout === "compact"}
      />
      <MonthSwitcher
        month={month}
        onChange={switchMonth}
        max={thisMonth}
        className={layout === "compact" ? "w-full justify-between" : undefined}
      />
    </div>
  );

  const head = <MonthHead kind={kind} month={month} summary={summary} />;
  const chart =
    list.data && cats.data ? (
      kind === "expense" ? (
        <DailyChart month={month} today={today} list={list.data} prev={prev.data} />
      ) : (
        <SourceBars list={list.data} cats={cats.data} />
      )
    ) : list.status === "error" ? null : (
      <Skeleton className="h-40" />
    );

  let journal: ReactNode;
  if (list.status === "error") {
    journal = <ErrorCard title={t("ops.error")} message={list.message} onRetry={list.retry} />;
  } else if (!list.data || !cats.data || !accounts.data) {
    journal = (
      <div className="flex flex-col gap-4" aria-busy>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ))}
      </div>
    );
  } else if (list.data.count === 0) {
    journal = (
      <EmptyState
        icon="receipt_long"
        title={t("ops.empty.title")}
        description={t("ops.empty.description")}
        action={
          <Button variant="secondary" icon="add" onClick={() => add(kind)}>
            {t("ops.add")}
          </Button>
        }
      />
    );
  } else {
    journal = (
      <Journal
        kind={kind}
        today={today}
        list={list.data}
        cats={cats.data}
        accounts={accounts.data}
        filter={filter}
        onFilter={setFilter}
      />
    );
  }

  const addButton =
    layout === "compact" ? undefined : (
      <button
        type="button"
        onClick={() => add(kind)}
        className="bg-action inline-flex h-9 touch:h-11 items-center gap-2 rounded-full px-4 t-label-lg transition-state hover:brightness-110"
      >
        <Icon name="add" size={20} />
        {t("ops.add")}
      </button>
    );

  const body =
    layout === "expanded" ? (
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-start gap-8">
        <div className="sticky top-6 flex flex-col gap-4 rounded-xl bg-surface p-5">
          {head}
          {chart}
        </div>
        <div>{journal}</div>
      </div>
    ) : (
      // pb-20 — щоб FAB не закривав останній рядок на телефоні.
      <div className={cn("flex flex-col gap-4", layout === "compact" && "pb-20")}>
        {head}
        {chart}
        {journal}
      </div>
    );

  return (
    <ScreenShell
      header={{ title: t("ops.title"), large: true, actions: addButton, tabs: controls }}
      primary={body}
    />
  );
}

function MonthHead({
  kind,
  month,
  summary,
}: {
  kind: Kind;
  month: string;
  summary: ReturnType<typeof useCommand<MonthSummary>>;
}) {
  const { t, locale } = useI18n();
  const label = t(kind === "expense" ? "ops.total.expense" : "ops.total.income", {
    month: monthTitle(month, locale, false),
  });
  if (summary.status === "error") {
    return <ErrorCard title={t("state.error")} message={summary.message} onRetry={summary.retry} />;
  }
  const s = summary.data;
  if (!s) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-4 w-56" />
      </div>
    );
  }
  const total = kind === "expense" ? s.expenseMinor : s.incomeMinor;
  const change = kind === "expense" ? s.change.expense : s.change.income;
  const cmp = compareParams(s.previous.month, s.uptoDay);
  const prevName = monthGenitive(s.previous.month, locale);
  return (
    <div className="flex flex-col gap-0.5">
      <p className="t-label-sm text-on-surface-muted">{label}</p>
      <p className={cn("t-amount", kind === "expense" ? "text-danger" : "text-accent")}>
        {kind === "expense"
          ? expenseMoney(total, s.baseCurrency)
          : money(total, s.baseCurrency, "always")}
      </p>
      <p className="flex flex-wrap items-baseline gap-x-2 t-body-md">
        <span className={cn("tabular-nums", kind === "expense" ? "text-danger" : "text-accent")}>
          {changeLine(change, s.baseCurrency)}
        </span>
        <span className="text-on-surface-muted">
          {cmp.full
            ? t("ops.compare.full", { month: prevName })
            : t("ops.compare.upto", { day: cmp.day, month: prevName })}
        </span>
      </p>
    </div>
  );
}

function DailyChart({
  month,
  today,
  list,
  prev,
}: {
  month: string;
  today: string;
  list: TxListResult;
  prev: TxListResult | undefined;
}) {
  const { t, locale } = useI18n();
  const days = daysInMonth(month);
  const upto = month === today.slice(0, 7) ? Number(today.slice(8)) : days;
  // Наростаючий підсумок, а не суми днів: великий платіж 1-го (оренда) не сплющує решту
  // графіка, а порівняння з минулим місяцем читається так само, як шапка «до N дня».
  const values = cumulative(dailyTotals(list.days, days)).slice(0, upto);
  const prevMonth = shiftMonth(month, -1);
  const compare = prev
    ? cumulative(dailyTotals(prev.days, daysInMonth(prevMonth))).slice(0, days)
    : undefined;
  return (
    <AreaChart
      values={values}
      compare={compare}
      length={days}
      currency={list.baseCurrency}
      caption={monthTitle(month, locale, false)}
      compareLabel={monthTitle(prevMonth, locale, false)}
      label={(i) => String(i + 1)}
      format={(v) => money(v, list.baseCurrency)}
      head={[t("chart.day"), t("chart.amount")]}
      height={170}
    />
  );
}

function SourceBars({ list, cats }: { list: TxListResult; cats: Category[] }) {
  const { t } = useI18n();
  const rows = byCategory(list.days.flatMap((d) => d.items)).slice(0, 6);
  if (rows.length === 0) return null;
  return (
    <GradientBars
      items={rows.map((r) => ({
        key: r.categoryId ?? "none",
        label: cats.find((c) => c.id === r.categoryId)?.name ?? t("ops.noCategory"),
        value: r.totalMinor,
      }))}
      currency={list.baseCurrency}
      caption={t("ops.chart.sources")}
      format={(v) => money(v, list.baseCurrency)}
      head={[t("chart.category"), t("chart.amount")]}
      height={170}
    />
  );
}

/** Ключ фільтра для операцій без категорії. */
const NONE = "none";

function Journal({
  kind,
  today,
  list,
  cats,
  accounts,
  filter,
  onFilter,
}: {
  kind: Kind;
  today: string;
  list: TxListResult;
  cats: Category[];
  accounts: AccountWithBalance[];
  filter: string | null;
  onFilter(id: string | null): void;
}) {
  const { t, locale } = useI18n();
  const { edit } = useTxActions();
  const base = list.baseCurrency;
  const groups = byCategory(list.days.flatMap((d) => d.items));
  const catOf = (id: string | null) => cats.find((c) => c.id === id);
  const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? "";
  const days = list.days
    .map((d) => ({
      ...d,
      items: filter ? d.items.filter((i) => (i.categoryId ?? NONE) === filter) : d.items,
    }))
    .filter((d) => d.items.length > 0);
  const sum = (items: Tx[]) => items.reduce((acc, i) => acc + i.baseAmountMinor, 0);

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="-mx-4 m-0 flex min-w-0 gap-2 overflow-x-auto border-0 px-4 py-0 [scrollbar-width:none]">
        <legend className="sr-only">{t("ops.filter")}</legend>
        <Chip
          label={t("ops.all")}
          count={list.count}
          selected={filter === null}
          onClick={() => onFilter(null)}
        />
        {groups.map((g) => (
          <Chip
            key={g.categoryId ?? "none"}
            label={catOf(g.categoryId)?.name ?? t("ops.noCategory")}
            count={g.count}
            selected={filter === (g.categoryId ?? NONE)}
            onClick={() => {
              const key = g.categoryId ?? NONE;
              onFilter(filter === key ? null : key);
            }}
          />
        ))}
      </fieldset>
      {days.map((d) => {
        const h = dayHeading(d.date, today, locale, {
          today: t("day.today"),
          yesterday: t("day.yesterday"),
        });
        const total = filter
          ? sum(d.items)
          : kind === "expense"
            ? d.totals.expenseMinor
            : d.totals.incomeMinor;
        return (
          <section key={d.date} className="flex flex-col">
            <h3 className="flex items-baseline justify-between border-b border-outline-variant pb-2 t-body-md text-on-surface-variant">
              <span>
                <b className="text-on-surface">{h.lead}</b> · {h.date}
              </span>
              <span className={cn("tabular-nums", kind === "income" && "text-accent")}>
                {kind === "expense" ? expenseMoney(total, base) : money(total, base, "always")}
              </span>
            </h3>
            <ul className="flex flex-col">
              {d.items.map((tx) => {
                const c = catOf(tx.categoryId);
                return (
                  <li key={tx.id}>
                    <button
                      type="button"
                      onClick={() => edit(tx.id)}
                      className="-mx-2 flex w-[calc(100%+var(--s-4))] items-center gap-3 rounded-md px-2 py-2.5 text-left transition-state hover:bg-surface"
                    >
                      <CategoryMark slot={c?.colorSlot} icon={c?.icon} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="t-label-lg truncate">
                          {tx.title || c?.name || t("ops.noCategory")}
                        </span>
                        <span className="t-body-md truncate text-on-surface-muted">
                          {[accName(tx.accountId), c?.name].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="flex flex-col items-end">
                        <span
                          className={cn(
                            "t-label-lg tabular-nums",
                            kind === "income" && "text-accent",
                          )}
                        >
                          {kind === "expense"
                            ? expenseMoney(tx.amountMinor, tx.currency)
                            : money(tx.amountMinor, tx.currency, "always")}
                        </span>
                        {tx.currency !== base && (
                          <span className="t-body-md tabular-nums text-on-surface-muted">
                            {money(tx.baseAmountMinor, base)}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
