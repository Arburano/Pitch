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
  IconButton,
  Input,
  ScreenShell,
  SegmentedControl,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { go, type Kind, type OpsFilter, replaceRoute } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { byCategory } from "../../shared/aggregate";
import { CategoryMark } from "../../shared/CategoryMark";
import { cumulative, dailyTotals } from "../../shared/chart";
import { AreaChart, GradientBars } from "../../shared/charts";
import { useCommand } from "../../shared/data";
import { FilterSheet } from "../../shared/FilterSheet";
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
import {
  cleanFilter,
  filterList,
  indexCategories,
  NO_CATEGORY,
  type Period,
  periodInput,
  periodLabel,
  periodOf,
  topCategory,
  withPeriod,
} from "../../shared/ops";
import { SwipeRow } from "../../shared/SwipeRow";
import { ErrorCard, FilterTag, MonthSwitcher, useTxActions } from "../../shared/ui";
import { TransferMark, TxDetails, useDeleteTx } from "./TxDetails";

const TOTAL_KEY: Record<Kind, MessageKey> = {
  expense: "ops.total.expense",
  income: "ops.total.income",
  transfer: "ops.total.transfer",
};
/** Скільки рядків журналу показуємо одразу (за «Увесь час» їх можуть бути тисячі). */
const PAGE = 150;

export function OperationsScreen({ kind, filter }: { kind: Kind; filter?: OpsFilter }) {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const today = todayLocal();
  const thisMonth = today.slice(0, 7);
  const period = periodOf(filter, thisMonth);
  const month = period.type === "month" ? period.month : null;
  const [sheet, setSheet] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const { add, edit } = useTxActions();
  const expanded = layout === "expanded";
  const compact = layout === "compact";

  const scope = {
    kind,
    ...(filter?.account ? { accountId: filter.account } : {}),
    ...(filter?.tag ? { tag: filter.tag } : {}),
  };
  const summary = useCommand<MonthSummary>("finance.summary.month", { month: month ?? thisMonth });
  const all = useCommand<TxListResult>("finance.tx.list", { ...periodInput(period), ...scope });
  const prevAll = useCommand<TxListResult>("finance.tx.list", {
    ...scope,
    month: shiftMonth(month ?? thisMonth, -1),
  });
  const cats = useCommand<Category[]>("finance.category.list", {});
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {
    includeArchived: true,
  });
  // Текст і категорія відбираються тут, а не запитом: чипи знають кількість у кожній категорії,
  // а пошук не блимає скелетоном на кожну літеру.
  const { q, category } = filter ?? {};
  const found = useMemo(
    () => (all.data && cats.data ? filterList(all.data, cats.data, { q }) : undefined),
    [all.data, cats.data, q],
  );
  const list = useMemo(
    () => (found && cats.data ? filterList(found, cats.data, { category }) : undefined),
    [found, cats.data, category],
  );
  const prev = useMemo(
    () =>
      prevAll.data && cats.data ? filterList(prevAll.data, cats.data, { q, category }) : undefined,
    [prevAll.data, cats.data, q, category],
  );

  const apply = (f: OpsFilter) => replaceRoute({ tab: "operations", kind, filter: cleanFilter(f) });
  const setPeriod = (p: Period) => apply(withPeriod(filter, p, thisMonth));
  const without = (key: keyof OpsFilter) => apply({ ...filter, [key]: undefined });
  const switchKind = (k: Kind) => {
    // Категорії в кожного типу свої — решта умов лишається.
    const { category: _, ...rest } = filter ?? {};
    go({ tab: "operations", kind: k, filter: rest });
  };

  const switcher =
    period.type === "month" ? (
      <MonthSwitcher
        month={period.month}
        onChange={(m) => setPeriod({ type: "month", month: m })}
        max={thisMonth}
        className={compact ? "w-full justify-between" : undefined}
      />
    ) : (
      <FilterTag
        label={periodLabel(period, locale, t("filter.period.all"))}
        onRemove={() => setPeriod({ type: "month", month: thisMonth })}
      />
    );
  const controls = (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 pb-2",
        compact ? "px-4" : "px-6",
      )}
    >
      <SegmentedControl
        label={t("ops.kind")}
        value={kind}
        onChange={switchKind}
        options={[
          { value: "expense", label: t("ops.expenses") },
          { value: "income", label: t("ops.incomes") },
          { value: "transfer", label: t("ops.transfers") },
        ]}
        block={compact}
      />
      {switcher}
    </div>
  );

  const accountName = accounts.data?.find((a) => a.id === filter?.account)?.name;
  const conditions = [filter?.account, filter?.tag, period.type === "month" ? null : period].filter(
    Boolean,
  ).length;
  const search = (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <SearchBox value={q ?? ""} onChange={(text) => apply({ ...filter, q: text })} />
        <IconButton
          icon="tune"
          variant={conditions > 0 ? "secondary" : "ghost"}
          label={conditions > 0 ? t("filter.open.count", { count: conditions }) : t("filter.open")}
          onClick={() => setSheet(true)}
          className={conditions > 0 ? "text-accent" : undefined}
        />
      </div>
      {(filter?.account || filter?.tag) && (
        <div className="flex flex-wrap gap-2">
          {filter.account && (
            <FilterTag label={accountName ?? t("tx.account")} onRemove={() => without("account")} />
          )}
          {filter.tag && <FilterTag label={`# ${filter.tag}`} onRemove={() => without("tag")} />}
        </div>
      )}
    </div>
  );

  // Порівняння з минулим місяцем — лише для всього місяця; інакше сума відібраного.
  const plain = month !== null && !q && !category && !filter?.account && !filter?.tag;
  const head =
    plain && kind !== "transfer" ? (
      <MonthHead kind={kind} month={month} summary={summary} />
    ) : (
      <FilteredHead
        kind={kind}
        list={list}
        label={
          period.type === "month"
            ? monthTitle(period.month, locale, false)
            : periodLabel(period, locale, t("filter.period.all.lower"))
        }
      />
    );
  let chart: ReactNode = null;
  // Під час пошуку результати важливіші за графік.
  if (!q && kind !== "transfer" && all.status !== "error") {
    if (!list || !cats.data) chart = <Skeleton className="h-40" />;
    else if (list.count === 0) chart = null;
    else if (kind === "income") chart = <SourceBars list={list} cats={cats.data} />;
    else if (month) chart = <DailyChart month={month} today={today} list={list} prev={prev} />;
  }

  const failed = [all, cats, accounts].find((x) => x.status === "error");
  let journal: ReactNode;
  if (failed?.status === "error") {
    journal = <ErrorCard title={t("ops.error")} message={failed.message} onRetry={failed.retry} />;
  } else if (!found || !list || !cats.data || !accounts.data) {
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
  } else if (list.count === 0 && plain) {
    journal = (
      <EmptyState
        icon={kind === "transfer" ? "swap_horiz" : "receipt_long"}
        title={t("ops.empty.title")}
        description={kind === "transfer" ? t("ops.transfer.hint") : t("ops.empty.description")}
        action={
          <Button variant="secondary" icon="add" onClick={() => add(kind)}>
            {t(kind === "transfer" ? "overview.add.transfer" : "ops.add")}
          </Button>
        }
      />
    );
  } else if (list.count === 0) {
    journal = (
      <EmptyState
        icon="search_off"
        title={t("ops.notFound.title")}
        description={t("ops.notFound.description", {
          period: periodLabel(period, locale, t("filter.period.all.lower")),
        })}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {period.type !== "all" && (
              <Button icon="history" onClick={() => setPeriod({ type: "all" })}>
                {t("ops.search.all")}
              </Button>
            )}
            <Button icon="filter_alt_off" onClick={() => apply({})}>
              {t("filter.reset")}
            </Button>
          </div>
        }
      />
    );
  } else {
    journal = (
      <Journal
        // Нові умови — список знову з початку.
        key={JSON.stringify([kind, filter])}
        kind={kind}
        today={today}
        found={found}
        list={list}
        cats={cats.data}
        accounts={accounts.data}
        category={category ?? null}
        onCategory={(key) => apply({ ...filter, category: key ?? undefined })}
        selected={expanded ? selected : null}
        onOpen={expanded ? setSelected : edit}
      />
    );
  }

  const addButton = compact ? undefined : (
    <button
      type="button"
      onClick={() => add(kind)}
      className="bg-action inline-flex h-9 touch:h-11 items-center gap-2 rounded-full px-4 t-label-lg transition-state hover:brightness-110"
    >
      <Icon name="add" size={20} />
      {t(kind === "transfer" ? "overview.add.transfer" : "ops.add")}
    </button>
  );

  const tx = list?.days.flatMap((d) => d.items).find((i) => i.id === selected);
  return (
    <>
      <ScreenShell
        header={{ title: t("ops.title"), large: true, actions: addButton, tabs: controls }}
        primary={
          // pb-20 — щоб FAB не закривав останній рядок на телефоні.
          <div className={cn("flex flex-col gap-4", compact && "pb-20")}>
            {search}
            {head}
            {chart}
            {journal}
          </div>
        }
        tertiary={
          expanded ? (
            <TxDetails
              tx={tx}
              category={cats.data?.find((c) => c.id === tx?.categoryId)}
              accounts={accounts.data ?? []}
              base={list?.baseCurrency ?? "UAH"}
            />
          ) : undefined
        }
      />
      <FilterSheet
        open={sheet}
        onClose={() => setSheet(false)}
        value={filter}
        fields={{ ...(kind === "transfer" ? {} : { categoryKind: kind }), tag: true, all: true }}
        onApply={apply}
      />
    </>
  );
}

/** Пошук: друкується одразу, у маршрут іде після паузи. */
function SearchBox({ value, onChange }: { value: string; onChange(text: string): void }) {
  const { t } = useI18n();
  const [text, setText] = useState(value);
  const [sent, setSent] = useState(value);
  // Маршрут змінився не звідси (скинули фільтри, «Назад») — поле йде за ним.
  if (value !== sent) {
    setSent(value);
    setText(value);
  }
  // Інші умови могли змінитися, поки тікає таймер, — кличемо найновіший обробник.
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: таймер — лише від тексту
  useEffect(() => {
    const next = text.trim();
    if (next === sent) return;
    const timer = setTimeout(() => {
      setSent(next);
      latest.current(next);
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <div className="relative min-w-0 flex-1">
      <Input
        icon="search"
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("ops.search")}
        aria-label={t("ops.search")}
        className={text ? "pr-12" : undefined}
      />
      {text && (
        <IconButton
          icon="close"
          label={t("ops.search.clear")}
          onClick={() => setText("")}
          className="absolute inset-y-0 right-0"
        />
      )}
    </div>
  );
}

/** Підсумок відібраних операцій (або переказів, які не є витратами). */
function FilteredHead({
  kind,
  list,
  label,
}: {
  kind: Kind;
  list: TxListResult | undefined;
  label: string;
}) {
  const { t } = useI18n();
  if (!list) return <Skeleton className="h-16 w-48" />;
  const base = list.baseCurrency;
  const total =
    kind === "expense"
      ? expenseMoney(list.totals.expenseMinor, base)
      : kind === "income"
        ? money(list.totals.incomeMinor, base, "always")
        : money(
            list.days.reduce((a, d) => a + d.items.reduce((s, i) => s + i.baseAmountMinor, 0), 0),
            base,
          );
  return (
    <div className="flex flex-col gap-0.5">
      <p className="t-label-sm text-on-surface-muted">{t(TOTAL_KEY[kind], { month: label })}</p>
      <p
        className={cn(
          "t-amount",
          kind === "expense" && "text-danger",
          kind === "income" && "text-accent",
        )}
      >
        {total}
      </p>
      <p className="t-body-md text-on-surface-muted">
        {t("overview.ops", { count: list.count })}
        {kind === "transfer" && ` · ${t("ops.transfer.hint")}`}
      </p>
    </div>
  );
}

function MonthHead({
  kind,
  month,
  summary,
}: {
  kind: "expense" | "income";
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

/** Групи днів із сумами; чипи категорій (верхній рівень) — кількість серед знайденого. */
function Journal({
  kind,
  today,
  found,
  list,
  cats,
  accounts,
  category,
  onCategory,
  selected,
  onOpen,
}: {
  kind: Kind;
  today: string;
  /** До відбору за категорією — для чипів. */
  found: TxListResult;
  list: TxListResult;
  cats: Category[];
  accounts: AccountWithBalance[];
  category: string | null;
  onCategory(key: string | null): void;
  selected: string | null;
  onOpen(id: string): void;
}) {
  const { t, locale } = useI18n();
  const { edit } = useTxActions();
  const [limit, setLimit] = useState(PAGE);
  const [swiped, setSwiped] = useState<string | null>(null);
  const del = useDeleteTx(() => setSwiped(null));
  const base = list.baseCurrency;
  const index = indexCategories(cats);
  const catName = (id: string | null) => cats.find((c) => c.id === id)?.name;
  const groups = byCategory(
    found.days.flatMap((d) =>
      d.items.map((i) => ({ ...i, categoryId: topCategory(i.categoryId, index) })),
    ),
  ).map((g) => ({
    key: g.categoryId ?? NO_CATEGORY,
    label: catName(g.categoryId) ?? t("ops.noCategory"),
    count: g.count,
  }));
  // Підкатегорія (з Аналітики чи шторки) — окремим чипом: серед верхнього рівня її немає.
  if (category && !groups.some((g) => g.key === category)) {
    const [id = ""] = category.split(":");
    const name = catName(id) ?? t("ops.noCategory");
    groups.unshift({
      key: category,
      label: category.endsWith(":own") ? t("ops.own", { name }) : name,
      count: list.count,
    });
  }
  const accName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? "—";

  let left = limit;
  const days = list.days.flatMap((d) => {
    if (left <= 0) return [];
    const items = d.items.slice(0, left);
    left -= items.length;
    return [{ ...d, items }];
  });

  const amount = (tx: Tx) =>
    kind === "expense"
      ? expenseMoney(tx.amountMinor, tx.currency)
      : money(tx.amountMinor, tx.currency, kind === "income" ? "always" : "auto");
  const second = (tx: Tx) => {
    const to = accounts.find((a) => a.id === tx.toAccountId);
    if (kind === "transfer" && to && tx.toAmountMinor !== null && to.currency !== tx.currency)
      return `→ ${money(tx.toAmountMinor, to.currency)}`;
    return tx.currency === base ? null : money(tx.baseAmountMinor, base);
  };

  return (
    <div className="flex flex-col gap-4">
      {kind !== "transfer" && (
        <fieldset className="-mx-4 m-0 flex min-w-0 gap-2 overflow-x-auto border-0 px-4 py-0 [scrollbar-width:none]">
          <legend className="sr-only">{t("ops.filter")}</legend>
          <Chip
            label={t("ops.all")}
            count={found.count}
            selected={category === null}
            onClick={() => onCategory(null)}
          />
          {groups.map((g) => (
            <Chip
              key={g.key}
              label={g.label}
              count={g.count}
              selected={category === g.key}
              onClick={() => onCategory(category === g.key ? null : g.key)}
            />
          ))}
        </fieldset>
      )}
      {days.map((d) => {
        const h = dayHeading(d.date, today, locale, {
          today: t("day.today"),
          yesterday: t("day.yesterday"),
        });
        return (
          <section key={d.date} className="flex flex-col">
            <h3 className="flex items-baseline justify-between border-b border-outline-variant pb-2 t-body-md text-on-surface-variant">
              <span>
                <b className="text-on-surface">{h.lead}</b> · {h.date}
                {d.date.slice(0, 4) !== today.slice(0, 4) && ` ${d.date.slice(0, 4)}`}
              </span>
              {kind !== "transfer" && (
                <span className={cn("tabular-nums", kind === "income" && "text-accent")}>
                  {kind === "expense"
                    ? expenseMoney(d.totals.expenseMinor, base)
                    : money(d.totals.incomeMinor, base, "always")}
                </span>
              )}
            </h3>
            <ul className="flex flex-col">
              {d.items.map((tx) => {
                const c = cats.find((x) => x.id === tx.categoryId);
                const extra = second(tx);
                const route = `${accName(tx.accountId)} → ${accName(tx.toAccountId)}`;
                const title =
                  tx.title || (kind === "transfer" ? route : (c?.name ?? t("ops.noCategory")));
                const sub =
                  kind === "transfer"
                    ? tx.title
                      ? route
                      : tx.note
                    : [accName(tx.accountId), c?.name].filter(Boolean).join(" · ");
                return (
                  <li key={tx.id}>
                    <SwipeRow
                      open={swiped === tx.id}
                      onOpenChange={(open) => {
                        del.disarm();
                        setSwiped(open ? tx.id : null);
                      }}
                      actions={[
                        {
                          icon: "edit",
                          label: t("ops.swipe.edit"),
                          onClick: () => {
                            setSwiped(null);
                            edit(tx.id);
                          },
                        },
                        {
                          icon: "delete",
                          label: t(del.armed === tx.id ? "ops.swipe.confirm" : "ops.swipe.delete"),
                          onClick: () => void del.remove(tx.id),
                          danger: true,
                        },
                      ]}
                    >
                      <button
                        type="button"
                        onClick={() => onOpen(tx.id)}
                        aria-current={selected === tx.id ? "true" : undefined}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left transition-state",
                          selected === tx.id ? "bg-surface-high" : "hover:bg-surface",
                        )}
                      >
                        {kind === "transfer" ? (
                          <TransferMark />
                        ) : (
                          <CategoryMark slot={c?.colorSlot} icon={c?.icon} />
                        )}
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="t-label-lg truncate">{title}</span>
                            {tx.tag && (
                              <span className="t-label-sm max-w-24 shrink-0 truncate rounded-full bg-surface-high px-2 py-0.5 normal-case text-on-surface-variant">
                                {tx.tag}
                              </span>
                            )}
                          </span>
                          {sub && (
                            <span className="t-body-md truncate text-on-surface-muted">{sub}</span>
                          )}
                        </span>
                        <span className="flex shrink-0 flex-col items-end">
                          <span
                            className={cn(
                              "t-label-lg tabular-nums",
                              kind === "income" && "text-accent",
                            )}
                          >
                            {amount(tx)}
                          </span>
                          {extra && (
                            <span className="t-body-md tabular-nums text-on-surface-muted">
                              {extra}
                            </span>
                          )}
                        </span>
                      </button>
                    </SwipeRow>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {list.count > limit && (
        <Button variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>
          {t("ops.more")}
        </Button>
      )}
    </div>
  );
}
