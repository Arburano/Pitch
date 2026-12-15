import {
  type AccountWithBalance,
  type HistoryRange,
  HOLDING_ASSETS,
  type HoldingAsset,
  type MarketResult,
  minorToDecimal,
  type Position,
  type PriceHistory,
  type Quote,
  SOURCE_LABELS,
} from "@study/finance-module";
import { Button, Chip, cn, Input, SegmentedControl, Sheet, Skeleton } from "@study/ui";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { AreaChart } from "../../shared/charts";
import { errorMessage, ReadOnlyError, useCommand, useFinance } from "../../shared/data";
import { dayShort, money, todayLocal } from "../../shared/format";
import {
  type BuyDraft,
  buyInput,
  buyTotalMinor,
  defaultPriceCurrency,
  formatPrice,
  formatQty,
  invalidBuyFields,
  parseRatePercent,
  signedPercent,
  stampWhen,
} from "../../shared/savingsForm";
import { ErrorCard } from "../../shared/ui";

export type SavingsTarget =
  | { kind: "transfer"; mode: "deposit" | "withdraw"; accountId?: string }
  | { kind: "buy"; accountId?: string; symbol?: string; asset?: HoldingAsset }
  | { kind: "position"; position: Position }
  | { kind: "account"; id?: string };

const SAVINGS_KINDS = new Set(["deposit", "broker", "crypto"]);
const CURRENCIES = ["UAH", "USD", "EUR", "GBP", "PLN"];
const label = "t-label-sm text-on-surface-muted";
const select =
  "h-10 touch:h-11 w-full min-w-0 rounded-md border border-outline-variant bg-surface-lowest px-3 t-body-md text-on-surface";
const submit =
  "bg-action inline-flex h-11 flex-1 items-center justify-center rounded-full t-label-lg transition-state hover:brightness-110 disabled:opacity-40";

/** Шторки екрана «Заощадження»: bottom sheet на телефоні, бічна панель інакше. */
export function SavingsSheets({
  target,
  onClose,
  onNotice,
  onTarget,
}: {
  target: SavingsTarget | null;
  onClose(): void;
  onNotice(text: string): void;
  onTarget(t: SavingsTarget): void;
}) {
  const { t } = useI18n();
  const done = (text: string) => {
    onNotice(text);
    onClose();
  };
  const title =
    target?.kind === "transfer"
      ? t(target.mode === "deposit" ? "transfer.deposit" : "transfer.withdraw")
      : target?.kind === "buy"
        ? t("buy.title")
        : target?.kind === "position"
          ? target.position.symbol
          : target?.kind === "account"
            ? t(target.id ? "account.edit" : "account.new")
            : "";
  const key =
    target?.kind === "position"
      ? target.position.holdingId
      : target
        ? `${target.kind}:${JSON.stringify(target)}`
        : "none";
  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={target?.kind === "position" ? (target.position.name ?? undefined) : undefined}
      closeLabel={t("common.close")}
    >
      {target?.kind === "transfer" && <TransferForm key={key} target={target} onDone={done} />}
      {target?.kind === "buy" && (
        <BuyForm
          key={key}
          target={target}
          onDone={done}
          onAddAccount={() => onTarget({ kind: "account" })}
        />
      )}
      {target?.kind === "position" && (
        <PositionDetail
          key={key}
          position={target.position}
          onDone={done}
          onBuyMore={() =>
            onTarget({
              kind: "buy",
              accountId: target.position.accountId,
              symbol: target.position.symbol,
              asset: target.position.asset,
            })
          }
        />
      )}
      {target?.kind === "account" && <AccountForm key={key} id={target.id} onDone={done} />}
    </Sheet>
  );
}

function useAccounts() {
  return useCommand<AccountWithBalance[]>("finance.account.list", {});
}

function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-busy>
      <Skeleton className="h-11" />
      <Skeleton className="h-11" />
      <Skeleton className="h-24" />
    </div>
  );
}

function Field({ id, text, children }: { id: string; text: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={label}>
        {text}
      </label>
      {children}
    </div>
  );
}

function useSubmit(onDone: (text: string) => void) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (what: string, fn: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await fn());
    } catch (err) {
      console.error(`finance: ${what} failed`, err);
      setError(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("tx.error", { message: errorMessage(err) }),
      );
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="t-body-md text-danger">
      {text}
    </p>
  );
}

// ── Поповнити / Вивести: переказ між рахунками (`finance.tx.add`, kind transfer) ──

function TransferForm({
  target,
  onDone,
}: {
  target: Extract<SavingsTarget, { kind: "transfer" }>;
  onDone(text: string): void;
}) {
  const { t } = useI18n();
  const accounts = useAccounts();
  if (accounts.status === "error") {
    return (
      <ErrorCard title={t("state.error")} message={accounts.message} onRetry={accounts.retry} />
    );
  }
  if (!accounts.data) return <Loading />;
  const list = accounts.data;
  if (list.length < 2)
    return <p className="t-body-md text-on-surface-muted">{t("transfer.noAccounts")}</p>;
  const savings = list.filter((a) => SAVINGS_KINDS.has(a.kind));
  const other = list.filter((a) => !SAVINGS_KINDS.has(a.kind));
  const pick = target.accountId
    ? list.find((a) => a.id === target.accountId)
    : (savings[0] ?? list[1]);
  const spare =
    (other.find((a) => a.id !== pick?.id) ?? list.find((a) => a.id !== pick?.id))?.id ?? "";
  const [from, to] = target.mode === "deposit" ? [spare, pick?.id ?? ""] : [pick?.id ?? "", spare];
  return (
    <TransferFields
      accounts={list}
      initialFrom={from}
      initialTo={to}
      mode={target.mode}
      onDone={onDone}
    />
  );
}

function TransferFields({
  accounts,
  initialFrom,
  initialTo,
  mode,
  onDone,
}: {
  accounts: AccountWithBalance[];
  initialFrom: string;
  initialTo: string;
  mode: "deposit" | "withdraw";
  onDone(text: string): void;
}) {
  const { t } = useI18n();
  const { mutate } = useFinance();
  const ids = useId();
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [amount, setAmount] = useState("");
  const [toAmount, setToAmount] = useState("");
  const [date, setDate] = useState(todayLocal());
  const { busy, error, setError, run } = useSubmit(onDone);
  const fa = accounts.find((a) => a.id === from);
  const ta = accounts.find((a) => a.id === to);
  const cross = fa && ta && fa.currency !== ta.currency;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (from === to) return setError(t("transfer.same"));
    if (!amount.trim() || (cross && !toAmount.trim())) return setError(t("transfer.invalid"));
    void run("recording the transfer", async () => {
      await mutate("finance.tx.add", {
        kind: "transfer",
        accountId: from,
        toAccountId: to,
        amount,
        ...(cross ? { toAmount } : {}),
        occurredAt: date,
        title: t(mode === "deposit" ? "savings.deposit" : "savings.withdraw"),
      });
      return t("transfer.saved");
    });
  };
  const options = accounts.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name} · {money(a.balanceMinor, a.currency)}
    </option>
  ));
  return (
    <form onSubmit={save} className="flex flex-col gap-5 pb-2">
      <Field id={`${ids}-from`} text={t("transfer.from")}>
        <select
          id={`${ids}-from`}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className={select}
        >
          {options}
        </select>
      </Field>
      <Field id={`${ids}-to`} text={t("transfer.to")}>
        <select
          id={`${ids}-to`}
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className={select}
        >
          {options}
        </select>
      </Field>
      <div className={cn("grid gap-3", cross ? "grid-cols-2" : "grid-cols-1")}>
        <Field id={`${ids}-amount`} text={t("transfer.amount", { currency: fa?.currency ?? "" })}>
          <Input
            id={`${ids}-amount`}
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            placeholder="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="tabular-nums"
          />
        </Field>
        {cross && (
          <Field
            id={`${ids}-toAmount`}
            text={t("transfer.toAmount", { currency: ta?.currency ?? "" })}
          >
            <Input
              id={`${ids}-toAmount`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={toAmount}
              onChange={(e) => setToAmount(e.target.value)}
              className="tabular-nums"
            />
          </Field>
        )}
      </div>
      <Field id={`${ids}-date`} text={t("transfer.date")}>
        <Input
          id={`${ids}-date`}
          type="date"
          value={date}
          required
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      <ErrorLine text={error} />
      <button type="submit" disabled={busy} className={submit}>
        {t("tx.save")}
      </button>
    </form>
  );
}

// ── Купити: `finance.holding.buy` ─────────────────────────────────────────

function BuyForm({
  target,
  onDone,
  onAddAccount,
}: {
  target: Extract<SavingsTarget, { kind: "buy" }>;
  onDone(text: string): void;
  onAddAccount(): void;
}) {
  const { t } = useI18n();
  const accounts = useAccounts();
  if (accounts.status === "error") {
    return (
      <ErrorCard title={t("state.error")} message={accounts.message} onRetry={accounts.retry} />
    );
  }
  if (!accounts.data) return <Loading />;
  const holders = accounts.data.filter((a) => a.kind === "broker" || a.kind === "crypto");
  if (holders.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="t-body-md text-on-surface-variant">{t("buy.noAccounts")}</p>
        <Button variant="primary" icon="add" onClick={onAddAccount}>
          {t("savings.addAccount")}
        </Button>
      </div>
    );
  }
  const asset = target.asset ?? "etf";
  const account =
    holders.find((a) => a.id === target.accountId) ??
    holders.find((a) => (asset === "crypto" ? a.kind === "crypto" : a.kind === "broker")) ??
    (holders[0] as AccountWithBalance);
  return (
    <BuyFields
      accounts={accounts.data}
      holders={holders}
      initial={{
        accountId: account.id,
        asset,
        symbol: target.symbol ?? "",
        quantity: "",
        price: "",
        currency: defaultPriceCurrency(asset, account.currency),
        payFromAccountId: "",
      }}
      onDone={onDone}
    />
  );
}

function BuyFields({
  accounts,
  holders,
  initial,
  onDone,
}: {
  accounts: AccountWithBalance[];
  holders: AccountWithBalance[];
  initial: BuyDraft;
  onDone(text: string): void;
}) {
  const { t } = useI18n();
  const { mutate, invoke } = useFinance();
  const ids = useId();
  const [d, setD] = useState<BuyDraft>(initial);
  const [touched, setTouched] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const { busy, error, run } = useSubmit(onDone);
  const set = (patch: Partial<BuyDraft>) => setD((x) => ({ ...x, ...patch }));
  const invalid = invalidBuyFields(d);
  const bad = (f: (typeof invalid)[number]) => touched && invalid.includes(f);
  const total = buyTotalMinor(d);

  const lookup = async () => {
    const symbol = d.symbol.trim();
    if (!symbol) return;
    try {
      const r = await invoke<MarketResult<Quote>>("finance.market.quote", {
        symbol,
        asset: d.asset === "crypto" ? "crypto" : "security",
      });
      setQuote(r.ok ? r.value : null);
      if (r.ok && !d.price) set({ price: r.value.price, currency: r.value.currency });
    } catch (e) {
      console.warn("finance: quote lookup failed", e);
      setQuote(null);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (invalid.length > 0) return;
    void run("recording the purchase", async () => {
      await mutate("finance.holding.buy", buyInput(d));
      return t("buy.saved");
    });
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-5 pb-2">
      <div className="grid grid-cols-2 gap-3">
        <Field id={`${ids}-account`} text={t("buy.account")}>
          <select
            id={`${ids}-account`}
            value={d.accountId}
            onChange={(e) => set({ accountId: e.target.value })}
            className={select}
          >
            {holders.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${ids}-asset`} text={t("buy.asset")}>
          <select
            id={`${ids}-asset`}
            value={d.asset}
            onChange={(e) => {
              set({ asset: e.target.value as HoldingAsset });
              setQuote(null);
            }}
            className={select}
          >
            {HOLDING_ASSETS.map((a) => (
              <option key={a} value={a}>
                {t(`buy.asset.${a}`)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field id={`${ids}-symbol`} text={t("buy.symbol")}>
          <Input
            id={`${ids}-symbol`}
            value={d.symbol}
            autoFocus={!d.symbol}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder={d.asset === "crypto" ? "BTC" : "VOO"}
            onChange={(e) => {
              set({ symbol: e.target.value });
              setQuote(null);
            }}
            onBlur={() => void lookup()}
            aria-invalid={bad("symbol")}
            className="uppercase"
          />
        </Field>
        <Field id={`${ids}-qty`} text={t("buy.quantity")}>
          <Input
            id={`${ids}-qty`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={d.quantity}
            onChange={(e) => set({ quantity: e.target.value })}
            aria-invalid={bad("quantity")}
            className="tabular-nums"
          />
        </Field>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
        <Field id={`${ids}-price`} text={t("buy.price", { currency: d.currency })}>
          <Input
            id={`${ids}-price`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={d.price}
            onChange={(e) => set({ price: e.target.value })}
            aria-invalid={bad("price")}
            className="tabular-nums"
          />
        </Field>
        <Field id={`${ids}-currency`} text={t("account.currency")}>
          <select
            id={`${ids}-currency`}
            value={d.currency}
            onChange={(e) => set({ currency: e.target.value })}
            className={select}
          >
            {[...new Set([...CURRENCIES, d.currency])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {quote && (
        <button
          type="button"
          onClick={() => set({ price: quote.price, currency: quote.currency })}
          className="t-body-md -mt-3 self-start text-accent hover:underline"
        >
          {t("buy.price.market", { price: formatPrice(quote.price, quote.currency) })}
          {quote.name ? ` · ${quote.name}` : ""}
        </button>
      )}
      <Field id={`${ids}-pay`} text={t("buy.pay")}>
        <select
          id={`${ids}-pay`}
          value={d.payFromAccountId}
          onChange={(e) => set({ payFromAccountId: e.target.value })}
          className={select}
        >
          <option value="">{t("buy.pay.cash")}</option>
          {accounts
            .filter((a) => a.id !== d.accountId)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {money(a.balanceMinor, a.currency)}
              </option>
            ))}
        </select>
      </Field>
      {total !== null && (
        <p className="t-title-md tabular-nums">
          {t("buy.total", { amount: money(total, d.currency) })}
        </p>
      )}
      {touched && invalid.length > 0 && <ErrorLine text={t("buy.invalid")} />}
      <ErrorLine text={error} />
      <button type="submit" disabled={busy} className={submit}>
        {t("buy.title")}
      </button>
    </form>
  );
}

// ── Деталі позиції: графік ціни, історія, зміна, видалення ─────────────────

const RANGES: HistoryRange[] = ["1m", "3m", "6m", "1y"];

function PositionDetail({
  position: p,
  onDone,
  onBuyMore,
}: {
  position: Position;
  onDone(text: string): void;
  onBuyMore(): void;
}) {
  const { t, locale } = useI18n();
  const { mutate } = useFinance();
  const ids = useId();
  const [range, setRange] = useState<HistoryRange>("3m");
  const [editing, setEditing] = useState(false);
  const [qty, setQty] = useState(p.quantity);
  const [cost, setCost] = useState(
    p.costMinor !== null ? minorToDecimal(p.costMinor, p.costCurrency) : "",
  );
  const [confirm, setConfirm] = useState(false);
  const { busy, error, setError, run } = useSubmit(onDone);
  const hist = useCommand<MarketResult<PriceHistory>>("finance.market.history", {
    symbol: p.symbol,
    range,
    asset: p.asset === "crypto" ? "crypto" : "security",
  });
  const points = hist.data?.ok ? hist.data.value.points : [];
  const priceMinor = (close: string) => {
    // Ціна для осі графіка — у мінімальних одиницях (центи); точність осі не критична.
    const [i = "0", f = ""] = close.split(".");
    return Number(i) * 100 + Number(f.slice(0, 2).padEnd(2, "0"));
  };

  const stat = (name: string, value: ReactNode, tone?: string) => (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-surface-high px-3 py-2">
      <span className="t-label-sm text-on-surface-muted">{name}</span>
      <span className={cn("t-label-lg truncate tabular-nums", tone)}>{value}</span>
    </div>
  );
  const tone = (v: number | null) =>
    v === null || v === 0 ? undefined : v > 0 ? "text-accent" : "text-danger";

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d+([.,]\d+)?$/.test(qty.trim()) || /^0+([.,]0+)?$/.test(qty.trim())) {
      return setError(t("position.invalid"));
    }
    void run("saving the holding", async () => {
      await mutate("finance.holding.update", {
        id: p.holdingId,
        quantity: qty,
        cost: cost.trim() === "" ? null : cost,
      });
      return t("position.saved");
    });
  };
  const remove = () => {
    if (!confirm) return setConfirm(true);
    void run("deleting the holding", async () => {
      await mutate("finance.holding.delete", { id: p.holdingId });
      return t("position.deleted");
    });
  };

  return (
    <div className="flex flex-col gap-5 pb-2">
      <div className="grid grid-cols-2 gap-2">
        {stat(t("position.value"), p.valueMinor !== null ? money(p.valueMinor, p.currency) : "—")}
        {stat(t("position.qty"), formatQty(p.quantity, locale))}
        {stat(
          t("position.price"),
          p.price ? formatPrice(p.price, p.currency) : t("savings.noPrice"),
        )}
        {stat(
          t("position.day"),
          p.dayChangeBp !== null ? signedPercent(p.dayChangeBp) : "—",
          tone(p.dayChangeBp),
        )}
        {stat(t("position.cost"), p.costMinor !== null ? money(p.costMinor, p.costCurrency) : "—")}
        {stat(
          t("position.gain"),
          p.gainMinor !== null
            ? `${money(p.gainMinor, p.currency, "always").replace("-", "−")}${p.gainBp !== null ? ` · ${signedPercent(p.gainBp)}` : ""}`
            : "—",
          tone(p.gainMinor),
        )}
      </div>
      <p className="t-body-md -mt-2 text-on-surface-muted">
        {t("position.account")}: {p.accountName}
      </p>

      <div className="flex flex-col gap-2">
        {hist.status === "error" ? (
          <ErrorCard title={t("state.error")} message={hist.message} onRetry={hist.retry} />
        ) : !hist.data ? (
          <Skeleton className="h-36" />
        ) : points.length < 2 ? (
          <p className="t-body-md text-on-surface-muted">{t("position.history.empty")}</p>
        ) : (
          <AreaChart
            values={points.map((x) => priceMinor(x.close))}
            length={points.length}
            currency="USD"
            caption={t("position.chart", { symbol: p.symbol })}
            height={140}
            fromZero={false}
            label={(i) => (points[i] ? dayShort(points[i].date, locale) : "")}
            format={(v) => money(v, hist.data?.ok ? hist.data.value.currency : p.currency)}
            head={[t("chart.date"), t("position.price")]}
          />
        )}
        <fieldset className="m-0 flex gap-2 border-0 p-0" aria-label={t("savings.range")}>
          {RANGES.map((r) => (
            <Chip
              key={r}
              label={t(`savings.range.${r}`)}
              selected={r === range}
              onClick={() => setRange(r)}
            />
          ))}
        </fieldset>
        {hist.data?.ok && (
          <p className="t-body-md text-on-surface-muted">
            {t("savings.stamp", {
              when: stampWhen(hist.data.fetchedAt, locale),
              source: SOURCE_LABELS[hist.data.value.source] ?? hist.data.value.source,
            })}
            {hist.data.stale && <span className="text-danger"> · {t("savings.stamp.stale")}</span>}
          </p>
        )}
      </div>

      {points.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="t-label-sm text-on-surface-muted">{t("position.history")}</h3>
          <ul className="flex flex-col divide-y divide-outline-variant">
            {points
              .slice(-6)
              .reverse()
              .map((x) => (
                <li key={x.date} className="flex justify-between py-1.5 t-body-md tabular-nums">
                  <span className="text-on-surface-variant">{dayShort(x.date, locale)}</span>
                  <span>
                    {formatPrice(x.close, hist.data?.ok ? hist.data.value.currency : p.currency)}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}

      {editing ? (
        <form onSubmit={save} className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Field id={`${ids}-qty`} text={t("position.qty")}>
              <Input
                id={`${ids}-qty`}
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="tabular-nums"
              />
            </Field>
            <Field id={`${ids}-cost`} text={t("position.cost.input", { currency: p.costCurrency })}>
              <Input
                id={`${ids}-cost`}
                inputMode="decimal"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                className="tabular-nums"
              />
            </Field>
          </div>
          <ErrorLine text={error} />
          <button type="submit" disabled={busy} className={submit}>
            {t("tx.save")}
          </button>
        </form>
      ) : (
        <>
          <ErrorLine text={error} />
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" icon="add" onClick={onBuyMore}>
              {t("position.buyMore")}
            </Button>
            <Button variant="secondary" icon="edit" onClick={() => setEditing(true)}>
              {t("position.edit")}
            </Button>
            <Button
              variant="secondary"
              icon="delete"
              onClick={remove}
              disabled={busy}
              className="text-danger"
            >
              {confirm ? t("position.delete.confirm") : t("position.delete")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// ── Рахунок заощаджень: новий (брокер/депозит/крипта) або параметри депозиту ──

type SavingsKind = "broker" | "deposit" | "crypto";
const ICON: Record<SavingsKind, string> = {
  broker: "monitoring",
  deposit: "account_balance",
  crypto: "currency_bitcoin",
};

function AccountForm({ id, onDone }: { id?: string; onDone(text: string): void }) {
  const { t } = useI18n();
  const accounts = useAccounts();
  if (accounts.status === "error") {
    return (
      <ErrorCard title={t("state.error")} message={accounts.message} onRetry={accounts.retry} />
    );
  }
  if (!accounts.data) return <Loading />;
  const prev = id ? (accounts.data.find((a) => a.id === id) ?? null) : null;
  return <AccountFields prev={prev} onDone={onDone} />;
}

function AccountFields({
  prev,
  onDone,
}: {
  prev: AccountWithBalance | null;
  onDone(text: string): void;
}) {
  const { t } = useI18n();
  const { mutate } = useFinance();
  const ids = useId();
  const [name, setName] = useState(prev?.name ?? "");
  const [kind, setKind] = useState<SavingsKind>(
    prev && SAVINGS_KINDS.has(prev.kind) ? (prev.kind as SavingsKind) : "deposit",
  );
  const [currency, setCurrency] = useState(prev?.currency ?? "UAH");
  const [opening, setOpening] = useState("");
  const [rate, setRate] = useState(
    prev?.rateBp != null ? String(prev.rateBp / 100).replace(".", ",") : "",
  );
  const [matures, setMatures] = useState(prev?.maturesOn ?? "");
  const { busy, error, setError, run } = useSubmit(onDone);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const rateBp = kind === "deposit" ? parseRatePercent(rate) : null;
    if (!name.trim() || rateBp === undefined) return setError(t("account.invalid"));
    void run("saving the account", async () => {
      const deposit = kind === "deposit" ? { rateBp, maturesOn: matures || null } : {};
      if (prev) {
        await mutate("finance.account.update", { id: prev.id, name, ...deposit });
      } else {
        await mutate("finance.account.add", {
          name,
          kind,
          currency,
          icon: ICON[kind],
          ...(opening.trim() ? { openingBalance: opening } : {}),
          ...deposit,
        });
      }
      return t("account.saved");
    });
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-5 pb-2">
      <Field id={`${ids}-name`} text={t("account.name")}>
        <Input
          id={`${ids}-name`}
          value={name}
          maxLength={80}
          autoFocus={!prev}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {!prev && (
        <div className="flex flex-col gap-2">
          <span className={label}>{t("account.kind")}</span>
          <SegmentedControl
            block
            label={t("account.kind")}
            value={kind}
            onChange={setKind}
            options={(["broker", "deposit", "crypto"] as const).map((k) => ({
              value: k,
              label: t(`account.kind.${k}`),
            }))}
          />
        </div>
      )}
      {!prev && (
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
          <Field id={`${ids}-opening`} text={t("account.opening")}>
            <Input
              id={`${ids}-opening`}
              inputMode="decimal"
              placeholder="0"
              value={opening}
              onChange={(e) => setOpening(e.target.value)}
              className="tabular-nums"
            />
          </Field>
          <Field id={`${ids}-currency`} text={t("account.currency")}>
            <select
              id={`${ids}-currency`}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className={select}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      {kind === "deposit" && (
        <div className="grid grid-cols-2 gap-3">
          <Field id={`${ids}-rate`} text={t("account.rate")}>
            <Input
              id={`${ids}-rate`}
              inputMode="decimal"
              placeholder="13,5"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              className="tabular-nums"
            />
          </Field>
          <Field id={`${ids}-matures`} text={t("account.matures")}>
            <Input
              id={`${ids}-matures`}
              type="date"
              value={matures}
              onChange={(e) => setMatures(e.target.value)}
            />
          </Field>
        </div>
      )}
      <ErrorLine text={error} />
      <button type="submit" disabled={busy} className={submit}>
        {t("tx.save")}
      </button>
    </form>
  );
}
