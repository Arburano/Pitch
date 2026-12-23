import {
  type AccountWithBalance,
  type BudgetMonth,
  type Category,
  daysInMonth,
  type MonthSummary,
  type NetWorth,
  type SavingsOverview,
  type SubDue,
  type TxListResult,
} from "@study/finance-module";
import { cn, EmptyState, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { byCategory, sharePct } from "../../shared/aggregate";
import { CategoryMark } from "../../shared/CategoryMark";
import { catBg, materialIcon } from "../../shared/category";
import { cumulative, dailyTotals } from "../../shared/chart";
import { HeroLine } from "../../shared/charts";
import { useCommand } from "../../shared/data";
import {
  changeLine,
  dayShort,
  expenseMoney,
  money,
  monthTitle,
  todayLocal,
  wholeMoney,
} from "../../shared/format";
import { NO_CATEGORY } from "../../shared/ops";
import { signedPercent } from "../../shared/savingsForm";
import { ErrorCard, Section, useTxActions } from "../../shared/ui";

export function OverviewScreen({ languageAction }: { languageAction: ReactNode }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const month = todayLocal().slice(0, 7);
  const summary = useCommand<MonthSummary>("finance.summary.month", { month });
  const expenses = useCommand<TxListResult>("finance.tx.list", { month, kind: "expense" });

  const hero = <Hero month={month} summary={summary} expenses={expenses} />;
  const tiles = <Tiles summary={summary} />;
  const top = <TopCategories expenses={expenses} />;
  const accounts = <Accounts row={layout === "expanded"} />;
  const budget = <BudgetCard />;
  const upcoming = <Upcoming />;
  const savings = <SavingsLink />;

  let body: ReactNode;
  if (layout === "expanded") {
    body = (
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(var(--inspector-w),1fr)] gap-6">
        <div className="flex min-w-0 flex-col gap-6">
          <div className="overflow-hidden rounded-xl">{hero}</div>
          {accounts}
        </div>
        <div className="flex flex-col gap-6">
          {tiles}
          {budget}
          {upcoming}
          {savings}
        </div>
        <div className="col-span-2">{top}</div>
      </div>
    );
  } else if (layout === "compact") {
    body = (
      <div className="flex flex-col gap-6">
        <div className="-mx-4 -mt-4">{hero}</div>
        {accounts}
        {tiles}
        {upcoming}
        {budget}
        {savings}
        {top}
      </div>
    );
  } else {
    body = (
      <div className="grid grid-cols-2 items-start gap-6">
        <div className="overflow-hidden rounded-xl">{hero}</div>
        <div className="flex flex-col gap-6">
          {accounts}
          {tiles}
          {upcoming}
          {budget}
          {savings}
          {top}
        </div>
      </div>
    );
  }

  return (
    <ScreenShell
      header={{ title: t("overview.title"), large: true, actions: languageAction }}
      primary={body}
    />
  );
}

function Hero({
  month,
  summary,
  expenses,
}: {
  month: string;
  summary: ReturnType<typeof useCommand<MonthSummary>>;
  expenses: ReturnType<typeof useCommand<TxListResult>>;
}) {
  const { t, locale } = useI18n();
  const { add } = useTxActions();
  const days = daysInMonth(month);
  const s = summary.data;
  const today = Number(todayLocal().slice(8));
  const series = expenses.data
    ? cumulative(dailyTotals(expenses.data.days, days)).slice(0, today)
    : [];
  return (
    <section
      className="bg-hero flex flex-col gap-4 px-5 pt-6 pb-5"
      aria-label={t("overview.title")}
    >
      <p className="t-label-sm opacity-80">
        {t("overview.balance", { month: monthTitle(month, locale, false) })}
      </p>
      {summary.status === "error" ? (
        <ErrorCard title={t("state.error")} message={summary.message} onRetry={summary.retry} />
      ) : s ? (
        <div className="flex flex-col gap-1">
          <p className="t-amount-hero">{money(s.netMinor, s.baseCurrency)}</p>
          <p className="t-body-md tabular-nums opacity-85">
            {changeLine(s.change.net, s.baseCurrency)}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-12 w-56 bg-hero-skeleton" />
          <Skeleton className="h-4 w-40 bg-hero-skeleton" />
        </div>
      )}
      {s && expenses.data ? (
        <HeroLine
          values={series}
          length={days}
          caption={t("overview.chart", { month: monthTitle(month, locale, false) })}
          label={(i) => String(i + 1)}
          format={(v) => money(v, s.baseCurrency)}
          head={[t("chart.day"), t("chart.amount")]}
        />
      ) : (
        <Skeleton className="h-30 w-full bg-hero-skeleton" />
      )}
      <div className="flex gap-6">
        <QuickAction
          icon="remove"
          label={t("overview.add.expense")}
          onClick={() => add("expense")}
        />
        <QuickAction icon="add" label={t("overview.add.income")} onClick={() => add("income")} />
        <QuickAction
          icon="swap_horiz"
          label={t("overview.add.transfer")}
          onClick={() => add("transfer")}
        />
      </div>
    </section>
  );
}

function QuickAction({ icon, label, onClick }: { icon: string; label: string; onClick(): void }) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-center gap-1.5">
      <span className="flex size-14 items-center justify-center rounded-full bg-bg/70 text-on-surface transition-state hover:bg-bg">
        <Icon name={icon} size={24} />
      </span>
      <span className="t-label-lg">{label}</span>
    </button>
  );
}

function Tiles({ summary }: { summary: ReturnType<typeof useCommand<MonthSummary>> }) {
  const { t } = useI18n();
  const s = summary.data;
  const tile = (label: string, value: ReactNode, sub: ReactNode, tone: "danger" | "accent") => (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-surface p-4">
      <span className="t-label-sm text-on-surface-muted">{label}</span>
      <span
        className={cn("t-title-lg tabular-nums", tone === "danger" ? "text-danger" : "text-accent")}
      >
        {value}
      </span>
      <span className="t-body-md truncate tabular-nums text-on-surface-variant">{sub}</span>
    </div>
  );
  if (!s) {
    return (
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3">
      {tile(
        t("overview.expense"),
        expenseMoney(s.expenseMinor, s.baseCurrency),
        changeLine(s.change.expense, s.baseCurrency),
        "danger",
      )}
      {tile(
        t("overview.income"),
        money(s.incomeMinor, s.baseCurrency, "always"),
        changeLine(s.change.income, s.baseCurrency),
        "accent",
      )}
    </div>
  );
}

function TopCategories({ expenses }: { expenses: ReturnType<typeof useCommand<TxListResult>> }) {
  const { t } = useI18n();
  const cats = useCommand<Category[]>("finance.category.list", {});
  const { add } = useTxActions();
  if (expenses.status === "error") {
    return (
      <ErrorCard title={t("state.error")} message={expenses.message} onRetry={expenses.retry} />
    );
  }
  if (!expenses.data || !cats.data) {
    return (
      <Section title={t("overview.top")}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </Section>
    );
  }
  const items = expenses.data.days.flatMap((d) => d.items);
  const rows = byCategory(items).slice(0, 5);
  const total = expenses.data.totals.expenseMinor;
  const base = expenses.data.baseCurrency;
  return (
    <Section title={t("overview.top")}>
      {rows.length === 0 ? (
        <EmptyState
          icon="donut_small"
          title={t("overview.top.empty")}
          action={
            <IconButton
              icon="add"
              label={t("overview.add.expense")}
              onClick={() => add("expense")}
            />
          }
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {rows.map((r) => {
            const c = cats.data.find((x) => x.id === r.categoryId);
            const pct = sharePct(r.totalMinor, total);
            return (
              <li key={r.categoryId ?? "none"}>
                <a
                  href={href({
                    tab: "operations",
                    kind: "expense",
                    filter: { category: r.categoryId ?? NO_CATEGORY },
                  })}
                  className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 transition-state hover:bg-surface"
                >
                  <CategoryMark slot={c?.colorSlot} icon={c?.icon} />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="t-label-lg truncate">{c?.name ?? t("ops.noCategory")}</span>
                      <span className="t-label-lg tabular-nums">{money(r.totalMinor, base)}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-high">
                      <div
                        className={cn("h-full rounded-full", catBg(c?.colorSlot))}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                  <span className="w-10 text-right t-mono-md text-on-surface-variant">{pct}%</span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/**
 * Рахунки: на expanded — картки в ряд, інакше карусель зі свайпом і крапками сторінок.
 * Тап — рухи рахунку за місяць. Рахунок із позиціями показує вартість разом із ними.
 */
function Accounts({ row }: { row: boolean }) {
  const { t } = useI18n();
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {});
  // Вартість позицій і курси — з кешу дня; поки їх немає, показуємо баланси.
  const worth = useCommand<NetWorth>("finance.networth", {});
  const scroller = useRef<HTMLUListElement>(null);
  const [page, setPage] = useState({ index: 0, count: 1 });
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el || el.clientWidth === 0) return;
    const count = Math.max(1, Math.ceil((el.scrollWidth - 1) / el.clientWidth));
    const max = el.scrollWidth - el.clientWidth;
    const index = max > 0 ? Math.round((el.scrollLeft / max) * (count - 1)) : 0;
    setPage((p) => (p.index === index && p.count === count ? p : { index, count }));
  }, []);
  const size = accounts.data?.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: size — картки з'явились або їх стало більше
  useEffect(() => {
    const el = scroller.current;
    if (!el || row) return;
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [measure, row, size]);
  if (accounts.status === "error") {
    return (
      <ErrorCard title={t("state.error")} message={accounts.message} onRetry={accounts.retry} />
    );
  }
  if (!accounts.data) {
    return (
      <Section title={t("overview.accounts")}>
        <div className="grid grid-cols-2 gap-3" aria-busy>
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      </Section>
    );
  }
  const card = (a: AccountWithBalance) => {
    const line = worth.data?.lines.find((l) => l.accountId === a.id);
    const base = worth.data?.baseCurrency;
    const holds = line && line.holdingsBaseMinor > 0 && line.baseMinor !== null && base;
    const sub = holds
      ? t("overview.account.withHoldings")
      : line && base && a.currency !== base && line.baseMinor !== null
        ? `≈ ${wholeMoney(line.baseMinor, base)}`
        : t(`account.kind.${a.kind}`);
    return (
      <a
        href={href({ tab: "operations", kind: "expense", filter: { account: a.id } })}
        aria-label={t("overview.account.open", { name: a.name })}
        className="flex h-full min-h-28 flex-col justify-between gap-3 rounded-lg bg-surface p-4 transition-state hover:bg-surface-high"
      >
        <span className="flex items-center gap-2 text-on-surface-variant">
          <Icon name={materialIcon(a.icon, "account_balance_wallet")} />
          <span className="t-label-lg min-w-0 flex-1 truncate">{a.name}</span>
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="t-title-md truncate tabular-nums">
            {holds ? wholeMoney(line.baseMinor ?? 0, base) : money(a.balanceMinor, a.currency)}
          </span>
          <span className="t-body-md truncate tabular-nums text-on-surface-muted">{sub}</span>
        </span>
      </a>
    );
  };
  if (row) {
    return (
      <Section title={t("overview.accounts")}>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
          {accounts.data.map((a) => (
            <li key={a.id}>{card(a)}</li>
          ))}
        </ul>
      </Section>
    );
  }
  return (
    <Section title={t("overview.accounts")}>
      <ul
        ref={scroller}
        onScroll={measure}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto [scrollbar-width:none]"
      >
        {accounts.data.map((a) => (
          <li key={a.id} className="w-[calc((100%-var(--s-3))/2)] shrink-0 snap-start">
            {card(a)}
          </li>
        ))}
      </ul>
      {page.count > 1 && (
        <div
          role="img"
          aria-label={t("overview.accounts.page", { n: page.index + 1, count: page.count })}
          className="flex justify-center gap-1.5 pt-1"
        >
          {Array.from({ length: page.count }, (_, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: крапки не переставляються
              key={i}
              className={cn(
                "size-1.5 rounded-full transition-state",
                i === page.index ? "bg-on-surface" : "bg-surface-highest",
              )}
            />
          ))}
        </div>
      )}
    </Section>
  );
}

/** «Бюджет місяця»: залишок, смуга й денний ліміт; без ліміту — запрошення задати. */
function BudgetCard() {
  const { t } = useI18n();
  const q = useCommand<BudgetMonth>("finance.budget.month", {});
  if (q.status === "error") {
    return <ErrorCard title={t("budget.error")} message={q.message} onRetry={q.retry} />;
  }
  if (!q.data) {
    return (
      <div aria-busy>
        <Skeleton className="h-28" />
      </div>
    );
  }
  const b = q.data;
  const base = b.baseCurrency;
  const fill = Math.min(100, (b.spentBp ?? 0) / 100);
  return (
    <a
      href={href({ tab: "budget", view: "month" })}
      aria-label={t("overview.budget.open")}
      className="flex flex-col gap-2 rounded-lg bg-surface px-4 py-3 transition-state hover:bg-surface-high"
    >
      <span className="flex items-center justify-between">
        <span className="t-label-sm text-on-surface-muted">{t("overview.budget")}</span>
        <Icon name="chevron_right" className="text-on-surface-muted" />
      </span>
      {b.limitMinor === null ? (
        <span className="t-body-md text-on-surface-variant">
          {t("budget.empty.title")} ·{" "}
          <span className="text-accent">{t("budget.empty.action")}</span>
        </span>
      ) : (
        <>
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className={cn("t-title-lg tabular-nums", b.over && "text-danger")}>
              {money(Math.abs(b.leftMinor ?? 0), base)}
            </span>
            <span className="t-body-md text-on-surface-muted">
              {t(b.over ? "overview.budget.over" : "overview.budget.left", {
                limit: money(b.limitMinor, base),
              })}
            </span>
          </span>
          <span className="relative h-2 overflow-hidden rounded-full bg-surface-high">
            <span
              className={cn(
                "absolute inset-y-0 left-0 rounded-full",
                b.over ? "bg-danger" : "bg-on-surface",
              )}
              style={{ width: `${fill}%` }}
            />
          </span>
          {!b.over && b.perDayMinor !== null && b.daysLeft > 0 && (
            <span className="t-body-md tabular-nums text-on-surface-variant">
              ≈ {wholeMoney(b.perDayMinor, base)} {t("budget.perDay")} ·{" "}
              {t("budget.daysLeft", { count: b.daysLeft })}
              {b.aheadOfPace && <span className="text-danger"> · {t("budget.ahead")}</span>}
            </span>
          )}
        </>
      )}
    </a>
  );
}

/** Плитка «Заощадження»: вартість (кеш ринку дня) і зміна за місяць; тап — екран Заощадження. */
function SavingsLink() {
  const { t } = useI18n();
  const q = useCommand<SavingsOverview>("finance.savings.overview", { range: "1m" });
  if (q.status === "error") {
    return <ErrorCard title={t("savings.error")} message={q.message} onRetry={q.retry} />;
  }
  if (!q.data) {
    return (
      <div aria-busy>
        <Skeleton className="h-20" />
      </div>
    );
  }
  const d = q.data;
  const delta = money(d.month.deltaMinor, d.baseCurrency, "always").replace("-", "−");
  const change = d.month.pctBp === null ? delta : `${delta} · ${signedPercent(d.month.pctBp)}`;
  return (
    <a
      href={href({ tab: "savings" })}
      aria-label={t("overview.savings.open")}
      className="flex items-center gap-3 rounded-lg bg-surface px-4 py-3 transition-state hover:bg-surface-high"
    >
      <Icon name="trending_up" className="text-accent" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-label-sm text-on-surface-muted">{t("overview.savings")}</span>
        <span className="t-title-lg tabular-nums">{money(d.totalMinor, d.baseCurrency)}</span>
        <span className="t-body-md truncate tabular-nums text-on-surface-variant">
          {d.empty ? t("savings.empty.title") : t("overview.savings.sub", { change })}
        </span>
      </span>
      <Icon name="chevron_right" className="text-on-surface-muted" />
    </a>
  );
}

/** Три найближчі списання підписок; «Усі» — екран Підписки. */
function Upcoming() {
  const { t, locale } = useI18n();
  const due = useCommand<SubDue>("finance.sub.due", { days: 31 });
  const all = (
    <a href={href({ tab: "subs" })} className="t-label-lg text-accent hover:underline">
      {t("overview.upcoming.all")}
    </a>
  );
  if (due.status === "error") {
    return <ErrorCard title={t("subs.error")} message={due.message} onRetry={due.retry} />;
  }
  const items = due.data?.charges.slice(0, 3);
  return (
    <Section title={t("overview.upcoming")} action={all}>
      {!items ? (
        <Skeleton className="h-16" />
      ) : items.length === 0 ? (
        <a
          href={href({ tab: "subs" })}
          className="t-body-md rounded-lg bg-surface px-4 py-3 text-on-surface-muted"
        >
          {t("overview.upcoming.empty")}
        </a>
      ) : (
        <ul className="flex flex-col divide-y divide-outline-variant rounded-lg bg-surface">
          {items.map((i) => (
            <li key={i.subscriptionId}>
              <a
                href={href({ tab: "subs" })}
                className="flex items-center gap-3 px-4 py-3 transition-state hover:bg-surface-high"
              >
                <Icon name="autorenew" className="text-on-surface-variant" />
                <span className="t-label-lg min-w-0 flex-1 truncate">{i.title}</span>
                <span
                  className={cn(
                    "t-label-sm rounded-full px-2 py-0.5 normal-case",
                    i.daysLeft === 0
                      ? "bg-accent-container text-accent"
                      : i.daysLeft < 0
                        ? "bg-surface-high text-danger"
                        : "bg-surface-high text-on-surface-variant",
                  )}
                >
                  {i.daysLeft === 0
                    ? t("subs.badge.today")
                    : i.daysLeft === 1
                      ? t("subs.badge.tomorrow")
                      : dayShort(i.date, locale)}
                </span>
                <span className="t-label-lg tabular-nums">{money(i.amountMinor, i.currency)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
