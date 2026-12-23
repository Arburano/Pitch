import {
  type CashLine,
  type Deposit,
  type HistoryRange,
  type Position,
  type RefreshResult,
  type SavingsGroup,
  type SavingsOverview,
  SOURCE_LABELS,
} from "@study/finance-module";
import {
  Button,
  Chip,
  cn,
  EmptyState,
  Icon,
  IconButton,
  ScreenShell,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { materialIcon } from "../../shared/category";
import { AreaChart } from "../../shared/charts";
import { errorMessage, useCommand, useFinance } from "../../shared/data";
import { dayShort, money } from "../../shared/format";
import { formatQty, ratePercent, signedPercent, stampWhen } from "../../shared/savingsForm";
import { ErrorCard, NoticeBar, Section } from "../../shared/ui";
import { usePullToRefresh } from "../../shared/usePullToRefresh";
import { SavingsSheets, type SavingsTarget } from "./SavingsSheets";

const RANGES: HistoryRange[] = ["1m", "3m", "6m", "1y"];

export function SavingsScreen() {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const { invoke, reload } = useFinance();
  const [range, setRange] = useState<HistoryRange>("6m");
  const [target, setTarget] = useState<SavingsTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const q = useCommand<SavingsOverview>("finance.savings.overview", { range });
  const compact = layout === "compact";

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  const refresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setNotice(t("savings.refreshing"));
    try {
      const r = await invoke<RefreshResult>("finance.market.refresh", { force: true });
      setNotice(
        r.failed.length
          ? t("savings.refresh.partial", { count: r.failed.length })
          : t("savings.refreshed"),
      );
    } catch (e) {
      console.error("finance: refreshing quotes failed", e);
      setNotice(errorMessage(e));
    } finally {
      setRefreshing(false);
      reload();
    }
  }, [invoke, reload, refreshing, t]);
  const pull = usePullToRefresh<HTMLDivElement>(() => void refresh(), layout !== "expanded");
  const close = useCallback(() => setTarget(null), []);
  const showNotice = useCallback((text: string) => {
    setTimeout(() => setNotice(text), 350);
  }, []);

  const refreshButton = (
    <IconButton
      icon="refresh"
      label={t("savings.refresh")}
      onClick={() => void refresh()}
      disabled={refreshing}
    />
  );

  let body: ReactNode;
  if (q.status === "error") {
    body = <ErrorCard title={t("savings.error")} message={q.message} onRetry={q.retry} />;
  } else if (!q.data) {
    body = <SavingsSkeleton layout={layout} />;
  } else if (q.data.empty) {
    body = (
      <EmptyState
        icon="savings"
        title={t("savings.empty.title")}
        description={t("savings.empty.description")}
        action={
          <Button variant="primary" icon="add" onClick={() => setTarget({ kind: "account" })}>
            {t("savings.addAccount")}
          </Button>
        }
      />
    );
  } else {
    const d = q.data;
    const summary = <Summary data={d} />;
    const chart = <ValueChart data={d} range={range} onRange={setRange} />;
    const actions = (
      <Actions
        busy={refreshing}
        onDeposit={() => setTarget({ kind: "transfer", mode: "deposit" })}
        onWithdraw={() => setTarget({ kind: "transfer", mode: "withdraw" })}
        onBuy={() => setTarget({ kind: "buy" })}
        onRefresh={() => void refresh()}
      />
    );
    const status = <MarketStatus data={d} />;
    const broker = (
      <BrokerSection
        data={d}
        onOpen={(p) => setTarget({ kind: "position", position: p })}
        onCash={(c) => setTarget({ kind: "transfer", mode: "deposit", accountId: c.accountId })}
      />
    );
    const deposits = (
      <DepositsSection
        group={d.deposits}
        base={d.baseCurrency}
        onOpen={(id) => setTarget({ kind: "account", id })}
      />
    );
    const crypto = (
      <CryptoSection
        group={d.crypto}
        base={d.baseCurrency}
        onOpen={(p) => setTarget({ kind: "position", position: p })}
      />
    );
    if (layout === "expanded") {
      body = (
        <div className="flex flex-col gap-6">
          <section className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-start gap-6 rounded-xl bg-surface p-5">
            <div className="flex flex-col gap-5">
              {summary}
              {actions}
              {status}
            </div>
            {chart}
          </section>
          <div className="grid grid-cols-3 items-start gap-6">
            <div className="rounded-xl bg-surface p-5">{broker}</div>
            <div className="rounded-xl bg-surface p-5">{deposits}</div>
            <div className="rounded-xl bg-surface p-5">{crypto}</div>
          </div>
        </div>
      );
    } else if (compact) {
      body = (
        <div className="flex flex-col gap-5">
          {summary}
          {chart}
          {actions}
          {status}
          {broker}
          {deposits}
          {crypto}
        </div>
      );
    } else {
      body = (
        <div className="grid grid-cols-2 items-start gap-6">
          <div className="flex flex-col gap-4">
            {summary}
            {chart}
            {actions}
            {status}
          </div>
          <div className="flex flex-col gap-5">
            {broker}
            {deposits}
            {crypto}
          </div>
        </div>
      );
    }
  }

  return (
    <>
      <ScreenShell
        header={{ title: t("savings.title"), large: true, actions: refreshButton }}
        primary={
          <div ref={pull.ref} className="flex flex-col">
            <PullIndicator pull={pull.pull} armed={pull.armed} refreshing={refreshing} />
            {body}
          </div>
        }
      />
      <SavingsSheets target={target} onClose={close} onNotice={showNotice} onTarget={setTarget} />
      <NoticeBar text={target ? null : notice} />
    </>
  );
}

function PullIndicator({
  pull,
  armed,
  refreshing,
}: {
  pull: number;
  armed: boolean;
  refreshing: boolean;
}) {
  const { t } = useI18n();
  if (pull <= 0 && !refreshing) return null;
  return (
    <div
      aria-hidden
      className="flex items-center justify-center gap-2 overflow-hidden text-on-surface-variant t-label-sm normal-case"
      style={{ height: refreshing ? 36 : pull }}
    >
      <Icon
        name="refresh"
        size={18}
        className={cn(
          "transition-state",
          (armed || refreshing) && "text-accent",
          refreshing && "animate-spin",
        )}
      />
      {refreshing ? t("savings.refreshing") : armed ? t("savings.release") : t("savings.pull")}
    </div>
  );
}

function SavingsSkeleton({ layout }: { layout: string }) {
  const top = (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-12 w-56" />
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-36" />
    </div>
  );
  const list = (
    <div className="flex flex-col gap-2">
      {[0, 1, 2, 3, 4].map((i) => (
        <Skeleton key={i} className="h-14" />
      ))}
    </div>
  );
  return (
    <div
      aria-busy
      className={cn(
        "gap-6",
        layout === "compact"
          ? "flex flex-col"
          : layout === "expanded"
            ? "flex flex-col"
            : "grid grid-cols-2",
      )}
    >
      {top}
      {layout === "expanded" ? (
        <div className="grid grid-cols-3 gap-6">
          {list}
          {list}
          {list}
        </div>
      ) : (
        list
      )}
    </div>
  );
}

const changeTone = (v: number | null) =>
  v === null || v === 0 ? "text-on-surface-variant" : v > 0 ? "text-accent" : "text-danger";

function Summary({ data }: { data: SavingsOverview }) {
  const { t } = useI18n();
  const base = data.baseCurrency;
  const delta = money(data.month.deltaMinor, base, "always").replace("-", "−");
  return (
    <div className="flex flex-col gap-1">
      <span className="t-label-sm text-on-surface-muted">{t("savings.total")}</span>
      <span className="t-amount-hero tabular-nums">{money(data.totalMinor, base)}</span>
      <span className="t-body-md flex flex-wrap gap-x-2 tabular-nums">
        <span className={cn("font-semibold", changeTone(data.month.deltaMinor))}>
          {data.month.pctBp === null ? delta : `${delta} · ${signedPercent(data.month.pctBp)}`}
        </span>
        <span className="text-on-surface-muted">{t("savings.month")}</span>
      </span>
      {data.unconverted.length > 0 && (
        <span className="t-body-md text-on-surface-muted">
          {t("savings.unconverted", { count: data.unconverted.length })}
        </span>
      )}
    </div>
  );
}

function ValueChart({
  data,
  range,
  onRange,
}: {
  data: SavingsOverview;
  range: HistoryRange;
  onRange(r: HistoryRange): void;
}) {
  const { t, locale } = useI18n();
  const values = data.series.map((p) => p.valueMinor);
  return (
    <div className="flex flex-col gap-2">
      <AreaChart
        values={values}
        length={values.length}
        currency={data.baseCurrency}
        caption={t("savings.chart")}
        height={150}
        fromZero={false}
        label={(i) => (data.series[i] ? dayShort(data.series[i].date, locale) : "")}
        format={(v) => money(v, data.baseCurrency)}
        head={[t("chart.date"), t("chart.amount")]}
      />
      <fieldset className="m-0 flex gap-2 border-0 p-0" aria-label={t("savings.range")}>
        {RANGES.map((r) => (
          <Chip
            key={r}
            label={t(`savings.range.${r}`)}
            selected={r === range}
            onClick={() => onRange(r)}
          />
        ))}
      </fieldset>
    </div>
  );
}

function Actions({
  busy,
  onDeposit,
  onWithdraw,
  onBuy,
  onRefresh,
}: {
  busy: boolean;
  onDeposit(): void;
  onWithdraw(): void;
  onBuy(): void;
  onRefresh(): void;
}) {
  const { t } = useI18n();
  const item = (
    icon: string,
    label: string,
    onClick: () => void,
    main = false,
    disabled = false,
  ) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-w-0 flex-1 flex-col items-center gap-1.5 disabled:opacity-50"
    >
      <span
        className={cn(
          "flex size-14 items-center justify-center rounded-full transition-state",
          main
            ? "bg-action hover:brightness-110"
            : "bg-surface-high text-on-surface hover:bg-surface-highest",
        )}
      >
        <Icon
          name={icon}
          size={24}
          className={busy && icon === "refresh" ? "animate-spin" : undefined}
        />
      </span>
      <span className="t-label-lg truncate">{label}</span>
    </button>
  );
  return (
    <nav aria-label={t("savings.actions")} className="flex gap-2">
      {item("add", t("savings.deposit"), onDeposit, true)}
      {item("arrow_upward", t("savings.withdraw"), onWithdraw)}
      {item("candlestick_chart", t("savings.buy"), onBuy)}
      {item("refresh", t("savings.refresh"), onRefresh, false, busy)}
    </nav>
  );
}

function sourceLabel(sources: string[]): string {
  return sources.map((s) => SOURCE_LABELS[s] ?? s).join(" / ");
}

/** «Дані на 12 груд, 18:30 · Yahoo Finance · кеш на день» + офлайн/застарілі. */
function MarketStatus({ data }: { data: SavingsOverview }) {
  const { t, locale } = useI18n();
  const m = data.market;
  const lines: ReactNode[] = [];
  if (!m.available) {
    lines.push(t("savings.noMarket"));
  } else if (m.fetchedAt === null) {
    if (data.broker.items.length + data.crypto.items.length > 0)
      lines.push(t("savings.stamp.none"));
  } else {
    lines.push(
      <>
        {t("savings.stamp", {
          when: stampWhen(m.fetchedAt, locale),
          source: sourceLabel(m.sources),
        })}
        {m.stale && <span className="text-danger"> · {t("savings.stamp.stale")}</span>}
      </>,
    );
  }
  if (m.unpriced > 0 && m.available) lines.push(t("savings.unpriced", { count: m.unpriced }));
  const offline = m.stale && m.error === "network";
  const down = m.stale && m.error !== null && m.error !== "network" && m.error !== "unsupported";
  if (lines.length === 0 && !offline && !down) return null;
  return (
    <div className="flex flex-col gap-1">
      {(offline || down) && (
        <p
          role="status"
          className="t-body-md flex items-center gap-2 rounded-md bg-surface-high px-3 py-2"
        >
          <Icon name={offline ? "cloud_off" : "warning"} size={18} />
          {offline ? t("savings.offline") : t("savings.providerDown")}
        </p>
      )}
      {lines.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: фіксований порядок рядків
        <p key={i} className="t-body-md text-on-surface-muted">
          {l}
        </p>
      ))}
    </div>
  );
}

function groupTitle(title: string, g: SavingsGroup<unknown>, base: string) {
  const own =
    g.sameCurrency && g.sameCurrency.currency !== base
      ? money(g.sameCurrency.minor, g.sameCurrency.currency)
      : null;
  return {
    title: own ? `${title} · ${own}` : title,
    action:
      g.items.length > 0 ? (
        <span className="t-label-lg tabular-nums text-on-surface-variant">
          {own ? `≈ ${money(g.totalMinor, base)}` : money(g.totalMinor, base)}
        </span>
      ) : undefined,
  };
}

function Ticker({ symbol }: { symbol: string }) {
  return (
    <span className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg bg-surface-high t-label-sm text-on-surface">
      {symbol.replace(/[-.=].*$/, "").slice(0, 4)}
    </span>
  );
}

function PositionRow({
  p,
  sub,
  value,
  onOpen,
  icon,
}: {
  p: Position;
  sub: string;
  value: string;
  onOpen(): void;
  icon?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-14 w-full items-center gap-3 rounded-md px-1 py-2 text-left transition-state hover:bg-surface-high"
    >
      {icon ?? <Ticker symbol={p.symbol} />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-label-lg truncate">{p.symbol}</span>
        <span className="t-body-md truncate text-on-surface-variant">{sub}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className="t-label-lg tabular-nums">{value}</span>
        <span className={cn("t-body-md font-semibold tabular-nums", changeTone(p.dayChangeBp))}>
          {p.dayChangeBp !== null
            ? signedPercent(p.dayChangeBp)
            : p.priced
              ? ""
              : t("savings.noPrice")}
        </span>
      </span>
    </button>
  );
}

function BrokerSection({
  data,
  onOpen,
  onCash,
}: {
  data: SavingsOverview;
  onOpen(p: Position): void;
  onCash(c: CashLine): void;
}) {
  const { t, locale } = useI18n();
  const g = data.broker;
  const head = groupTitle(t("savings.broker"), g, data.baseCurrency);
  const cash = data.cash.filter((c) => c.kind !== "crypto" || c.cashMinor !== 0);
  return (
    <Section title={head.title} action={head.action}>
      {g.items.length === 0 && cash.length === 0 ? (
        <p className="t-body-md py-2 text-on-surface-muted">{t("savings.empty.broker")}</p>
      ) : (
        <ul className="flex flex-col">
          {g.items.map((p) => (
            <li key={p.holdingId}>
              <PositionRow
                p={p}
                sub={[t("savings.qty", { qty: formatQty(p.quantity, locale) }), p.name]
                  .filter(Boolean)
                  .join(" · ")}
                value={p.valueMinor !== null ? money(p.valueMinor, p.currency) : "—"}
                onOpen={() => onOpen(p)}
              />
            </li>
          ))}
          {cash.map((c) => (
            <li key={c.accountId}>
              <button
                type="button"
                onClick={() => onCash(c)}
                className="flex min-h-14 w-full items-center gap-3 rounded-md px-1 py-2 text-left transition-state hover:bg-surface-high"
              >
                <span className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg bg-surface-high text-on-surface-variant">
                  <Icon name="payments" size={20} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-label-lg truncate">{t("savings.cash")}</span>
                  <span className="t-body-md truncate text-on-surface-variant">{c.name}</span>
                </span>
                <span className="t-label-lg tabular-nums">{money(c.cashMinor, c.currency)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function DepositsSection({
  group: g,
  base,
  onOpen,
}: {
  group: SavingsGroup<Deposit>;
  base: string;
  onOpen(accountId: string): void;
}) {
  const { t, locale } = useI18n();
  const head = groupTitle(t("savings.deposits"), g, base);
  return (
    <Section title={head.title} action={head.action}>
      {g.items.length === 0 ? (
        <p className="t-body-md py-2 text-on-surface-muted">{t("savings.empty.deposits")}</p>
      ) : (
        <ul className="flex flex-col">
          {g.items.map((d) => {
            const sub = [
              d.rateBp !== null ? t("savings.deposit.rate", { rate: ratePercent(d.rateBp) }) : null,
              d.maturesOn
                ? t(d.matured ? "savings.deposit.matured" : "savings.deposit.until", {
                    date: dayShortYear(d.maturesOn, locale),
                  })
                : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <li key={d.accountId}>
                <button
                  type="button"
                  onClick={() => onOpen(d.accountId)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-md px-1 py-2 text-left transition-state hover:bg-surface-high"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-high text-on-surface-variant">
                    <Icon name={materialIcon("account_balance")} size={20} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="t-label-lg truncate">{d.name}</span>
                    <span
                      className={cn(
                        "t-body-md",
                        d.matured ? "text-danger" : "text-on-surface-variant",
                      )}
                    >
                      {sub}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end">
                    <span className="t-label-lg tabular-nums">
                      {money(d.balanceMinor, d.currency)}
                    </span>
                    {d.monthlyIncomeMinor !== null && (
                      <span className="t-body-md tabular-nums text-on-surface-variant">
                        {t("savings.deposit.income", {
                          amount: money(d.monthlyIncomeMinor, d.currency),
                        })}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

const COIN_ICONS: Record<string, string> = { BTC: "currency_bitcoin" };

function CryptoSection({
  group: g,
  base,
  onOpen,
}: {
  group: SavingsGroup<Position>;
  base: string;
  onOpen(p: Position): void;
}) {
  const { t, locale } = useI18n();
  return (
    <Section
      title={t("savings.crypto")}
      action={
        g.items.length > 0 ? (
          <span className="t-label-lg tabular-nums text-on-surface-variant">
            {money(g.totalMinor, base)}
          </span>
        ) : undefined
      }
    >
      {g.items.length === 0 ? (
        <p className="t-body-md py-2 text-on-surface-muted">{t("savings.empty.crypto")}</p>
      ) : (
        <ul className="flex flex-col">
          {g.items.map((p) => (
            <li key={p.holdingId}>
              <PositionRow
                p={p}
                icon={
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-high text-on-surface-variant">
                    {COIN_ICONS[p.symbol] ? (
                      <Icon name={COIN_ICONS[p.symbol] as string} size={20} />
                    ) : (
                      <span className="t-mono-md">{p.symbol.slice(0, 3)}</span>
                    )}
                  </span>
                }
                sub={[
                  `${formatQty(p.quantity, locale)} ${p.symbol}`,
                  p.fetchedAt
                    ? t("savings.dataOn", {
                        date: stampWhen(p.fetchedAt, locale).split(",")[0] ?? "",
                      })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                value={
                  p.baseMinor !== null
                    ? money(p.baseMinor, base)
                    : p.valueMinor !== null
                      ? money(p.valueMinor, p.currency)
                      : "—"
                }
                onOpen={() => onOpen(p)}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** «14 бер 2027» / «14 Mar 2027». */
export function dayShortYear(date: string, locale: "uk" | "en"): string {
  return `${dayShort(date, locale)} ${date.slice(0, 4)}`;
}
