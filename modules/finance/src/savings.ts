import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { type AccountWithBalance, accountsWithBalances } from "./catalog";
import { type FinanceCtx, type Holding, readSettings, timeZoneOf } from "./context";
import { addDays, dayOf, localDateOf } from "./dates";
import { mulToMinor } from "./decimal";
import { HISTORY_RANGES, type HistoryRange, type MarketErrorCode } from "./market/types";
import { convertMinor, divRoundHalfEven } from "./money";
import {
  cashOf,
  computeNetWorth,
  liveHoldings,
  marketAssetOf,
  type NetWorth,
  rateCache,
  type ValuedHolding,
  valueHoldings,
} from "./valuation";

const { finTx } = schema;

/** Рахунки заощаджень: депозит, брокер, крипта — і будь-який рахунок, де є позиції. */
const SAVINGS_KINDS = new Set(["deposit", "broker", "crypto"]);

export interface Position {
  holdingId: string;
  accountId: string;
  accountName: string;
  symbol: string;
  name: string | null;
  asset: Holding["asset"];
  quantity: string;
  /** Валюта ціни й `valueMinor`. */
  currency: string;
  /** Ціна за одиницю (десятковий рядок); null — котирування немає. */
  price: string | null;
  valueMinor: number | null;
  baseMinor: number | null;
  /** Зміна ціни за день, bp. */
  dayChangeBp: number | null;
  costMinor: number | null;
  costCurrency: string;
  /** Прибуток/збиток у валюті ціни (вартість − собівартість), якщо валюти збігаються. */
  gainMinor: number | null;
  gainBp: number | null;
  priced: boolean;
  stale: boolean;
  /** Момент ціни за провайдером (ISO 8601). */
  asOf: string | null;
  fetchedAt: number | null;
  source: string | null;
}

export interface Deposit {
  accountId: string;
  name: string;
  institution: string | null;
  currency: string;
  balanceMinor: number;
  baseMinor: number | null;
  /** Ставка, bp (1350 = 13,5% річних). */
  rateBp: number | null;
  maturesOn: string | null;
  /** Строк минув. */
  matured: boolean;
  /** Дохід на місяць ≈ баланс × ставка / 12 (без капіталізації), у валюті рахунку. */
  monthlyIncomeMinor: number | null;
}

export interface CashLine {
  accountId: string;
  name: string;
  kind: AccountWithBalance["kind"];
  currency: string;
  /** Вільні гроші рахунку (баланс мінус собівартість позицій). */
  cashMinor: number;
  baseMinor: number | null;
}

export interface SavingsGroup<T> {
  items: T[];
  /** Разом у базовій валюті (без елементів без курсу). */
  totalMinor: number;
  /** Сума у валюті, якщо всі елементи в одній валюті («Брокер · $ 1 980»). */
  sameCurrency: { currency: string; minor: number } | null;
}

export interface SeriesPoint {
  date: string;
  valueMinor: number;
}

export interface MarketStamp {
  /** Найстаріший момент отримання серед використаних котирувань (мс UTC); null — немає. */
  fetchedAt: number | null;
  /** Момент ціни за провайдером (найстаріший). */
  asOf: string | null;
  sources: string[];
  /** Хоч одне значення — з кешу після збою мережі або з попереднього дня. */
  stale: boolean;
  /** Чому свіже не отримано (перша помилка). */
  error: MarketErrorCode | null;
  /** Позицій без ціни (оцінено за собівартістю чи не оцінено). */
  unpriced: number;
  /** Чи підключено ринок (у Tauri й демо — так). */
  available: boolean;
}

export interface SavingsOverview {
  baseCurrency: string;
  today: string;
  /** Нічого відкласти: немає рахунків заощаджень і позицій. */
  empty: boolean;
  totalMinor: number;
  /** Зміна з кінця минулого місяця. */
  month: { fromDate: string; deltaMinor: number; pctBp: number | null };
  range: HistoryRange;
  series: SeriesPoint[];
  broker: SavingsGroup<Position>;
  crypto: SavingsGroup<Position>;
  deposits: SavingsGroup<Deposit>;
  /** Вільні гроші на брокерських/крипто-рахунках. */
  cash: CashLine[];
  /** Рахунки без курсу до базової — не входять у суму. */
  unconverted: string[];
  market: MarketStamp;
}

const RANGE_DAYS: Record<HistoryRange, number> = { "1m": 30, "3m": 91, "6m": 182, "1y": 365 };
/** Не більше стількох точок у серії (1 рік — кожен третій день). */
const MAX_POINTS = 130;

function toPosition(v: ValuedHolding, accountName: string): Position {
  const h = v.holding;
  const sameCur = h.costMinor !== null && h.currency === v.currency;
  const gain =
    v.priced && sameCur && v.valueMinor !== null ? v.valueMinor - (h.costMinor ?? 0) : null;
  return {
    holdingId: h.id,
    accountId: h.accountId,
    accountName,
    symbol: h.symbol,
    name: v.quote?.name ?? null,
    asset: h.asset,
    quantity: h.quantity,
    currency: v.currency,
    price: v.quote?.price ?? null,
    valueMinor: v.valueMinor,
    baseMinor: v.baseMinor,
    dayChangeBp: v.quote?.changeBp ?? null,
    costMinor: h.costMinor,
    costCurrency: h.currency,
    gainMinor: gain,
    gainBp:
      gain !== null && h.costMinor
        ? Number(divRoundHalfEven(BigInt(gain) * 10_000n, BigInt(h.costMinor)))
        : null,
    priced: v.priced,
    stale: v.stale,
    asOf: v.quote?.asOf ?? null,
    fetchedAt: v.fetchedAt,
    source: v.quote?.source ?? null,
  };
}

function group<T>(
  items: T[],
  base: (t: T) => number | null,
  own: (t: T) => [string, number | null],
) {
  const totalMinor = items.reduce((a, t) => a + (base(t) ?? 0), 0);
  const curs = new Set(items.map((t) => own(t)[0]));
  const sameCurrency =
    items.length > 0 && curs.size === 1 && items.every((t) => own(t)[1] !== null)
      ? {
          currency: [...curs][0] as string,
          minor: items.reduce((a, t) => a + (own(t)[1] ?? 0), 0),
        }
      : null;
  return { items, totalMinor, sameCurrency };
}

/** Дати серії від `from` до `to` включно з кроком (останньою завжди йде `to`). */
function seriesDates(from: string, to: string, days: number): string[] {
  const step = Math.max(1, Math.ceil(days / MAX_POINTS));
  const out: string[] = [];
  for (let d = to; d >= from; d = addDays(d, -step)) out.push(d);
  return out.reverse();
}

/** Баланси рахунків на кінець кожної з дат (у валюті рахунку). */
async function balancesAt(
  ctx: FinanceCtx,
  accounts: readonly AccountWithBalance[],
  dates: readonly string[],
): Promise<Map<string, number[]>> {
  const ids = new Set(accounts.map((a) => a.id));
  const rows = await ctx.store.db
    .select({
      kind: finTx.kind,
      accountId: finTx.accountId,
      toAccountId: finTx.toAccountId,
      amountMinor: finTx.amountMinor,
      toAmountMinor: finTx.toAmountMinor,
      localDate: finTx.localDate,
    })
    .from(finTx)
    .where(and(eq(finTx.isDeleted, false)))
    .all();
  const deltas = new Map<string, { date: string; v: number }[]>();
  const push = (id: string | null, date: string, v: number) => {
    if (!id || !ids.has(id)) return;
    const list = deltas.get(id) ?? [];
    list.push({ date, v });
    deltas.set(id, list);
  };
  for (const r of rows) {
    if (r.kind === "income") push(r.accountId, r.localDate, r.amountMinor);
    else push(r.accountId, r.localDate, -r.amountMinor);
    if (r.kind === "transfer") push(r.toAccountId, r.localDate, r.toAmountMinor ?? r.amountMinor);
  }
  const out = new Map<string, number[]>();
  for (const a of accounts) {
    const list = (deltas.get(a.id) ?? []).sort((x, y) => x.date.localeCompare(y.date));
    let acc = a.openingBalanceMinor;
    let i = 0;
    out.set(
      a.id,
      dates.map((d) => {
        while (i < list.length && (list[i] as { date: string }).date <= d) {
          acc += (list[i] as { v: number }).v;
          i++;
        }
        return acc;
      }),
    );
  }
  return out;
}

export const savingsOverview = defineCommand({
  id: "finance.savings.overview",
  summary:
    "Savings and investments: total in base currency, change for the month, value series, broker positions, deposits, crypto",
  input: z.object({
    range: z.enum(HISTORY_RANGES).default("6m").describe("value series range"),
    cacheOnly: z
      .boolean()
      .default(false)
      .describe("only cached market data (no network): fast first paint"),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<SavingsOverview> => {
    const today = localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
    const { baseCurrency: base } = await readSettings(ctx);
    const rate = rateCache(ctx, base, today);
    const mopts = { cacheOnly: input.cacheOnly };
    const all = await accountsWithBalances(ctx, false);
    const names = new Map(all.map((a) => [a.id, a.name]));
    const holdings = (await liveHoldings(ctx)).filter((h) => names.has(h.accountId));
    const withHoldings = new Set(holdings.map((h) => h.accountId));
    const accounts = all.filter((a) => SAVINGS_KINDS.has(a.kind) || withHoldings.has(a.id));
    const valued = await valueHoldings(ctx, holdings, rate, base, mopts);

    const positions = valued.map((v) => toPosition(v, names.get(v.holding.accountId) ?? ""));
    const own = (p: Position): [string, number | null] => [p.currency, p.valueMinor];
    const broker = group(
      positions.filter((p) => p.asset !== "crypto"),
      (p) => p.baseMinor,
      own,
    );
    const crypto = group(
      positions.filter((p) => p.asset === "crypto"),
      (p) => p.baseMinor,
      own,
    );

    const unconverted: string[] = [];
    const depositItems: Deposit[] = [];
    const cash: CashLine[] = [];
    let accountsBase = 0;
    for (const a of accounts) {
      const fx = await rate(a.currency);
      const c = cashOf(a, holdings);
      const cb = fx ? convertMinor(c, a.currency, base, fx) : null;
      if (cb === null) unconverted.push(a.id);
      else accountsBase += cb;
      if (a.kind === "deposit" && !withHoldings.has(a.id)) {
        depositItems.push({
          accountId: a.id,
          name: a.name,
          institution: a.institution,
          currency: a.currency,
          balanceMinor: a.balanceMinor,
          baseMinor: cb,
          rateBp: a.rateBp,
          maturesOn: a.maturesOn,
          matured: a.maturesOn !== null && a.maturesOn < today,
          monthlyIncomeMinor:
            a.rateBp !== null && a.balanceMinor > 0
              ? Number(divRoundHalfEven(BigInt(a.balanceMinor) * BigInt(a.rateBp), 120_000n))
              : null,
        });
      } else if (c !== 0 || !withHoldings.has(a.id)) {
        cash.push({
          accountId: a.id,
          name: a.name,
          kind: a.kind,
          currency: a.currency,
          cashMinor: c,
          baseMinor: cb,
        });
      }
    }
    const deposits = group(
      depositItems,
      (d) => d.baseMinor,
      (d) => [d.currency, d.balanceMinor],
    );
    const totalMinor = accountsBase + broker.totalMinor + crypto.totalMinor;

    // ── Серія вартості: поточний склад портфеля за минулими цінами + фактичні баланси рахунків.
    // Курси — сьогоднішні (лінія показує рух активів, а не курсу). Історія — 1 рік, кеш на день.
    const range = input.range;
    const monthEnd = addDays(dayOf(today.slice(0, 7), 1), -1);
    const from = addDays(today, -RANGE_DAYS[range]);
    const dates = seriesDates([from, monthEnd].sort()[0] as string, today, RANGE_DAYS[range]);
    if (!dates.includes(monthEnd)) {
      dates.push(monthEnd);
      dates.sort();
    }
    const bal = await balancesAt(ctx, accounts, dates);
    const values = dates.map(() => 0);
    for (const a of accounts) {
      const fx = await rate(a.currency);
      if (!fx) continue;
      const own = holdings.filter((h) => h.accountId === a.id);
      const cost = own
        .filter((h) => h.currency === a.currency)
        .reduce((s, h) => s + (h.costMinor ?? 0), 0);
      (bal.get(a.id) ?? []).forEach((b, i) => {
        const c = own.length ? Math.max(0, b - cost) : b;
        values[i] = (values[i] ?? 0) + convertMinor(c, a.currency, base, fx);
      });
    }
    // Історії всіх позицій — паралельно (кожна — з кешу дня або один запит).
    const histories = await Promise.all(
      valued.map(async (v) => {
        const fx = v.baseMinor === null ? null : await rate(v.currency);
        const hist =
          v.priced && fx && ctx.market
            ? await ctx.market.history(v.holding.symbol, "1y", marketAssetOf(v.holding), mopts)
            : null;
        return { fx, hist };
      }),
    );
    for (const [k, v] of valued.entries()) {
      if (v.baseMinor === null) continue;
      const h = v.holding;
      const { fx, hist } = histories[k] ?? { fx: null, hist: null };
      const pts = hist?.ok && hist.value.currency === v.currency ? hist.value.points : [];
      let j = 0;
      let last: string | null = null;
      dates.forEach((d, i) => {
        while (j < pts.length && (pts[j] as { date: string }).date <= d) {
          last = (pts[j] as { close: string }).close;
          j++;
        }
        // Сьогодні — поточна ціна; до першої точки історії — найперша відома ціна.
        const close = d === today ? null : (last ?? pts[0]?.close ?? null);
        values[i] =
          (values[i] ?? 0) +
          (close && fx ? mulToMinor([h.quantity, close, fx], base) : (v.baseMinor ?? 0));
      });
    }
    const series = dates.map((date, i) => ({ date, valueMinor: values[i] ?? 0 }));
    const startValue = series.find((p) => p.date === monthEnd)?.valueMinor ?? totalMinor;
    const deltaMinor = totalMinor - startValue;

    const priced = valued.filter((v) => v.priced);
    const fetched = priced.map((v) => v.fetchedAt ?? 0).filter(Boolean);
    const asOfs = priced
      .map((v) => v.quote?.asOf ?? "")
      .filter(Boolean)
      .sort();
    return {
      baseCurrency: base,
      today,
      empty: accounts.length === 0 && holdings.length === 0,
      totalMinor,
      month: {
        fromDate: monthEnd,
        deltaMinor,
        pctBp:
          startValue > 0
            ? Number(divRoundHalfEven(BigInt(deltaMinor) * 10_000n, BigInt(startValue)))
            : null,
      },
      range,
      series: series.filter((p) => p.date >= from),
      broker,
      crypto,
      deposits,
      cash,
      unconverted,
      market: {
        fetchedAt: fetched.length ? Math.min(...fetched) : null,
        asOf: asOfs[0] ?? null,
        sources: [...new Set(priced.map((v) => v.quote?.source ?? "").filter(Boolean))].sort(),
        stale: valued.some((v) => v.stale),
        error: valued.find((v) => v.error)?.error ?? null,
        unpriced: valued.filter((v) => !v.priced).length,
        available: ctx.market !== undefined,
      },
    };
  },
});

export const netWorth = defineCommand({
  id: "finance.networth",
  summary:
    "Net worth today in base currency: accounts (free cash) plus holdings at market value, with per-account lines",
  input: z.object({ cacheOnly: z.boolean().default(false) }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<NetWorth> =>
    computeNetWorth(ctx, localDateOf(ctx.now().getTime(), timeZoneOf(ctx)), {
      cacheOnly: input.cacheOnly,
    }),
});
