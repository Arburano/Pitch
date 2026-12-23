import { schema } from "@study/db";
import { and, desc, eq } from "drizzle-orm";
import { type AccountWithBalance, accountsWithBalances } from "./catalog";
import { type FinanceCtx, type Holding, readSettings, repos } from "./context";
import { mulToMinor, parseDec } from "./decimal";
import { FinanceError } from "./errors";
import type { MarketAsset, MarketErrorCode, MarketOptions, Quote } from "./market/types";
import { convertMinor, divRoundHalfEven, exponentOf, isRate } from "./money";

const { finTx } = schema;

/** Клас активу для провайдерів ринку. */
export const marketAssetOf = (h: Pick<Holding, "asset">): MarketAsset =>
  h.asset === "crypto" ? "crypto" : "security";

/**
 * Курс валюти до базової на сьогодні: `ctx.rates` (кеш ринку, мережа) або — якщо немає —
 * останній знімок `fx_rate` в операціях цієї валюти. null — курсу немає зовсім.
 */
export async function rateToBase(
  ctx: FinanceCtx,
  currency: string,
  base: string,
  today: string,
): Promise<string | null> {
  if (currency === base) return "1";
  const r = ctx.rates ? await ctx.rates(currency, base, today) : null;
  if (r && isRate(r)) return r;
  const row = await ctx.store.db
    .select({ fx: finTx.fxRate })
    .from(finTx)
    .where(and(eq(finTx.isDeleted, false), eq(finTx.currency, currency)))
    .orderBy(desc(finTx.occurredAt))
    .get();
  return row?.fx && isRate(row.fx) ? row.fx : null;
}

/** Кешує курси до базової в межах одного обчислення. */
export function rateCache(ctx: FinanceCtx, base: string, today: string) {
  const memo = new Map<string, Promise<string | null>>();
  return (currency: string) => {
    let p = memo.get(currency);
    if (!p) {
      p = rateToBase(ctx, currency, base, today);
      memo.set(currency, p);
    }
    return p;
  };
}

/** Сума в `from` → у `to`, коли курс задано навпаки: `rate` одиниць `from` за 1 `to`. */
export function divideByRate(minor: number, from: string, to: string, rate: string): number {
  if (!isRate(rate)) throw new FinanceError("invalid", `Bad exchange rate "${rate}"`);
  const r = parseDec(rate);
  const num = BigInt(minor) * 10n ** BigInt(r.scale + exponentOf(to));
  const out = divRoundHalfEven(num, r.int * 10n ** BigInt(exponentOf(from)));
  if (out > BigInt(Number.MAX_SAFE_INTEGER) || out < -BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new FinanceError("invalid", "Amount is too large");
  }
  return Number(out);
}

/**
 * Конвертер сум між двома валютами через базову (курси на `date`, `rateToBase`), а якщо котрогось
 * курсу немає — за прямим курсом пари. Немає жодного — помилка з підказкою `hint`.
 */
export async function converter(ctx: FinanceCtx, date: string, hint: string) {
  const { baseCurrency: base } = await readSettings(ctx);
  return async (minor: number, from: string, to: string): Promise<number> => {
    if (from === to) return minor;
    const a = await rateToBase(ctx, from, base, date);
    const b = await rateToBase(ctx, to, base, date);
    // b — базової за 1 `to`, тож на неї ділимо.
    if (a && b) return divideByRate(convertMinor(minor, from, base, a), base, to, b);
    const direct = ctx.rates ? await ctx.rates(from, to, date) : null;
    if (direct && isRate(direct)) return convertMinor(minor, from, to, direct);
    throw new FinanceError("invalid", `No ${from}→${to} rate: ${hint} in ${to}`);
  };
}

export interface ValuedHolding {
  holding: Holding;
  /** Котирування (зокрема застаріле з кешу); null — ціни немає. */
  quote: Quote | null;
  /** Мс UTC, коли котирування отримано з мережі. */
  fetchedAt: number | null;
  stale: boolean;
  error: MarketErrorCode | null;
  /** Валюта вартості: валюта котирування або (без ціни) валюта позиції. */
  currency: string;
  /** Кількість × ціна в `currency`; без ціни — собівартість; null — немає ні того, ні іншого. */
  valueMinor: number | null;
  /** У базовій валюті — кількість × ціна × курс, округлено один раз; null — без курсу/ціни. */
  baseMinor: number | null;
  /** Чи оцінено за ринком (а не за собівартістю). */
  priced: boolean;
}

/** Ринкова вартість позицій. Без ринку чи ціни — за собівартістю (`priced: false`). */
export async function valueHoldings(
  ctx: FinanceCtx,
  holdings: readonly Holding[],
  rate: (currency: string) => Promise<string | null>,
  base: string,
  opts: MarketOptions = {},
): Promise<ValuedHolding[]> {
  return Promise.all(
    holdings.map(async (h): Promise<ValuedHolding> => {
      const r = ctx.market ? await ctx.market.quote(h.symbol, marketAssetOf(h), opts) : null;
      if (r?.ok) {
        const q = r.value;
        const fx = await rate(q.currency);
        return {
          holding: h,
          quote: q,
          fetchedAt: r.fetchedAt,
          stale: r.stale,
          error: r.error ?? null,
          currency: q.currency,
          valueMinor: mulToMinor([h.quantity, q.price], q.currency),
          baseMinor: fx ? mulToMinor([h.quantity, q.price, fx], base) : null,
          priced: true,
        };
      }
      const fx = h.costMinor === null ? null : await rate(h.currency);
      return {
        holding: h,
        quote: null,
        fetchedAt: null,
        stale: true,
        error: r && !r.ok ? r.error : "unsupported",
        currency: h.currency,
        valueMinor: h.costMinor,
        baseMinor:
          h.costMinor !== null && fx ? convertMinor(h.costMinor, h.currency, base, fx) : null,
        priced: false,
      };
    }),
  );
}

/**
 * Вільні гроші рахунку з позиціями: баланс мінус собівартість позицій у валюті рахунку, не менше 0.
 * Поповнення брокера — переказ на рахунок; купівля позиції «з’їдає» вільні гроші через її
 * собівартість (окремої операції не треба). Позиція без поповнення (внесена заднім числом) не
 * робить баланс від'ємним. Рахунки без позицій — баланс як є.
 */
export function cashOf(account: AccountWithBalance, holdings: readonly Holding[]): number {
  const own = holdings.filter((h) => h.accountId === account.id);
  if (own.length === 0) return account.balanceMinor;
  const cost = own
    .filter((h) => h.currency === account.currency)
    .reduce((a, h) => a + (h.costMinor ?? 0), 0);
  return Math.max(0, account.balanceMinor - cost);
}

export interface NetWorthLine {
  accountId: string;
  name: string;
  kind: AccountWithBalance["kind"];
  currency: string;
  balanceMinor: number;
  /** Вільні гроші (баланс мінус собівартість позицій рахунку). */
  cashMinor: number;
  /** `cashMinor` у базовій валюті; null — курсу немає. */
  cashBaseMinor: number | null;
  /** Ринкова вартість позицій рахунку в базовій валюті. */
  holdingsBaseMinor: number;
  /** Позиції рахунку без курсу/ціни — не враховані. */
  holdingsUnconverted: number;
  /** Разом у базовій: вільні гроші + позиції; null — немає курсу для грошей рахунку. */
  baseMinor: number | null;
}

export interface NetWorth {
  baseCurrency: string;
  asOf: string;
  /** Чистий капітал: рахунки (вільні гроші) + позиції за ринком, у базовій валюті. */
  totalMinor: number;
  accountsMinor: number;
  holdingsMinor: number;
  lines: NetWorthLine[];
  holdings: ValuedHolding[];
  /** Рахунки без курсу (id) — не входять у суму. */
  unconverted: string[];
  /** Позиції без ціни й собівартості або без курсу (id) — не входять у суму. */
  holdingsUnconverted: string[];
}

export async function liveHoldings(ctx: FinanceCtx): Promise<Holding[]> {
  return (await repos(ctx).holdings.list()).sort(
    (a, b) => a.symbol.localeCompare(b.symbol) || a.id.localeCompare(b.id),
  );
}

/** Капітал на сьогодні (`today` — YYYY-MM-DD у поясі користувача). */
export async function computeNetWorth(
  ctx: FinanceCtx,
  today: string,
  opts: MarketOptions = {},
): Promise<NetWorth> {
  const { baseCurrency: base } = await readSettings(ctx);
  const rate = rateCache(ctx, base, today);
  const accounts = await accountsWithBalances(ctx, true);
  const ids = new Set(accounts.map((a) => a.id));
  // Позиції на видалених рахунках не рахуються (рахунок пішов — і його вміст).
  const holdings = (await liveHoldings(ctx)).filter((h) => ids.has(h.accountId));
  const valued = await valueHoldings(ctx, holdings, rate, base, opts);
  const lines: NetWorthLine[] = [];
  const unconverted: string[] = [];
  let accountsMinor = 0;
  for (const a of accounts) {
    const cash = cashOf(a, holdings);
    const fx = await rate(a.currency);
    const cashBase = fx ? convertMinor(cash, a.currency, base, fx) : null;
    const own = valued.filter((v) => v.holding.accountId === a.id);
    const hb = own.reduce((s, v) => s + (v.baseMinor ?? 0), 0);
    if (cashBase === null) unconverted.push(a.id);
    else accountsMinor += cashBase;
    lines.push({
      accountId: a.id,
      name: a.name,
      kind: a.kind,
      currency: a.currency,
      balanceMinor: a.balanceMinor,
      cashMinor: cash,
      cashBaseMinor: cashBase,
      holdingsBaseMinor: hb,
      holdingsUnconverted: own.filter((v) => v.baseMinor === null).length,
      baseMinor: cashBase === null ? null : cashBase + hb,
    });
  }
  const holdingsMinor = valued.reduce((s, v) => s + (v.baseMinor ?? 0), 0);
  return {
    baseCurrency: base,
    asOf: today,
    totalMinor: accountsMinor + holdingsMinor,
    accountsMinor,
    holdingsMinor,
    lines,
    holdings: valued,
    unconverted,
    holdingsUnconverted: valued.filter((v) => v.baseMinor === null).map((v) => v.holding.id),
  };
}
