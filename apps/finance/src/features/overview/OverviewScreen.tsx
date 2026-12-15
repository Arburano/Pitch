import {
  type AccountWithBalance,
  type Category,
  daysInMonth,
  type MonthSummary,
  type SavingsOverview,
  type SubDue,
  type TxListResult,
} from "@study/finance-module";
import { cn, EmptyState, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import type { ReactNode } from "react";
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
} from "../../shared/format";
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
  const accounts = <Accounts />;
  const upcoming = <Upcoming />;
  const savings = <SavingsLink />;

  let body: ReactNode;
  if (layout === "expanded") {
    body = (
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(var(--inspector-w),1fr)] gap-6">
        <div className="overflow-hidden rounded-xl">{hero}</div>
        <div className="flex flex-col gap-6">
          {tiles}
          {savings}
          {upcoming}
          {accounts}
        </div>
        <div className="col-span-2">{top}</div>
      </div>
    );
  } else if (layout === "compact") {
    body = (
      <div className="flex flex-col gap-6">
        <div className="-mx-4 -mt-4">{hero}</div>
        {tiles}
        {savings}
        {upcoming}
        {top}
        {accounts}
      </div>
    );
  } else {
    body = (
      <div className="grid grid-cols-2 items-start gap-6">
        <div className="overflow-hidden rounded-xl">{hero}</div>
        <div className="flex flex-col gap-6">
          {tiles}
          {savings}
          {upcoming}
          {top}
          {accounts}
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
              <li key={r.categoryId ?? "none"} className="flex items-center gap-3 py-2">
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
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function Accounts() {
  const { t } = useI18n();
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {});
  if (accounts.status === "error") {
    return (
      <ErrorCard title={t("state.error")} message={accounts.message} onRetry={accounts.retry} />
    );
  }
  return (
    <Section title={t("overview.accounts")}>
      {!accounts.data ? (
        <Skeleton className="h-16" />
      ) : (
        <ul className="flex flex-col divide-y divide-outline-variant rounded-lg bg-surface">
          {accounts.data.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-4 py-3">
              <Icon
                name={materialIcon(a.icon, "account_balance_wallet")}
                className="text-on-surface-variant"
              />
              <span className="t-label-lg flex-1 truncate">{a.name}</span>
              <span className="t-label-lg tabular-nums">{money(a.balanceMinor, a.currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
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
