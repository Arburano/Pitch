import { type LocalStore, listMarketCache, readMarketCache, writeMarketCache } from "@study/db";
import { z } from "zod";
import { localDateOf } from "../dates";
import { decToString, divDec, mulDec, parseDec } from "../decimal";
import { isCrypto } from "../money";
import { coingeckoProvider, nbuProvider, validPrice, yahooProvider } from "./providers";
import {
  type FxRate,
  type FxSource,
  type HistoryRange,
  type HttpGet,
  type MarketAsset,
  type MarketData,
  MarketError,
  type MarketErrorCode,
  type MarketOptions,
  type MarketProvider,
  type MarketResult,
  type PriceHistory,
  type Quote,
} from "./types";

export interface MarketChains {
  /** Курси: НБУ → Yahoo. */
  fx: MarketProvider[];
  /** Акції, ETF, фонди, облігації: Yahoo. */
  security: MarketProvider[];
  /** Крипта: CoinGecko → Yahoo (`BTC-USD`). */
  crypto: MarketProvider[];
}

/**
 * Типові ланцюжки провайдерів (рішення 5 у docs/finance/PLAN.md). `fxSource` читається при
 * кожному запиті курсу: `yahoo` ставить Yahoo першим, інакше — НБУ → Yahoo.
 */
export function defaultChains(http: HttpGet, fxSource: () => FxSource = () => "nbu"): MarketChains {
  const nbu = nbuProvider(http);
  const yahoo = yahooProvider(http);
  const cg = coingeckoProvider(http);
  return {
    get fx() {
      return fxSource() === "yahoo" ? [yahoo, nbu] : [nbu, yahoo];
    },
    security: [yahoo],
    crypto: [cg, yahoo],
  };
}

export interface MarketDataOptions {
  store: LocalStore;
  chains: MarketChains;
  now(): Date;
  timeZone: string;
  /** Після збою не ходити в мережу за тим самим ключем стільки мс (крім `force`). Типово 15 хв. */
  retryAfterMs?: number;
  /** `force` не ходить у мережу, якщо значення отримано менше ніж стільки мс тому. Типово 60 с. */
  minForceIntervalMs?: number;
}

const quoteSchema = z.object({
  symbol: z.string(),
  name: z.string().nullable(),
  currency: z.string(),
  price: z.string().refine(validPrice),
  prevClose: z.string().nullable(),
  changeBp: z.number().nullable(),
  asOf: z.string(),
  source: z.string(),
});
const historySchema = z.object({
  symbol: z.string(),
  currency: z.string(),
  range: z.enum(["1m", "3m", "6m", "1y"]),
  points: z.array(z.object({ date: z.string(), close: z.string().refine(validPrice) })),
  asOf: z.string(),
  source: z.string(),
});
const fxSchema = z.object({
  from: z.string(),
  to: z.string(),
  date: z.string(),
  rate: z.string().refine(validPrice),
  asOf: z.string(),
  source: z.string(),
});

/** Ключі `fin_market_cache`. Дата — в кінці, тож `listMarketCache` дає найновіші першими. */
export const cacheKeys = {
  quote: (asset: MarketAsset, symbol: string) => `quote:${asset}:${symbol}`,
  history: (asset: MarketAsset, symbol: string, range: HistoryRange) =>
    `history:${asset}:${symbol}:${range}`,
  fx: (from: string, to: string, date: string) => `fx:${from}:${to}:${date}`,
  fxPrefix: (from: string, to: string) => `fx:${from}:${to}:`,
};

const errorCode = (e: unknown): MarketErrorCode => (e instanceof MarketError ? e.code : "network");

/**
 * `MarketData` з кешем на календарний день у `fin_market_cache` (локальна, не синхронізується):
 * - значення, отримане сьогодні (за поясом пристрою), — свіже, мережу не чіпаємо (≤ 1 запит
 *   на символ на день), крім `force`;
 * - інакше йдемо по ланцюжку провайдерів; перший успіх пишемо в кеш;
 * - усі провайдери впали → останнє значення з кешу зі `stale: true` і кодом помилки;
 *   кешу немає → `{ ok: false }`. Винятків назовні немає.
 * Курси на минулу дату незмінні: раз отримавши, більше не питаємо.
 */
export function createMarketData(opts: MarketDataOptions): MarketData {
  const db = opts.store.db;
  const retryAfter = opts.retryAfterMs ?? 15 * 60_000;
  const minForce = opts.minForceIntervalMs ?? 60_000;
  const failedAt = new Map<string, { at: number; code: MarketErrorCode }>();
  const inflight = new Map<string, Promise<unknown>>();
  const today = () => localDateOf(opts.now().getTime(), opts.timeZone);
  const fetchedToday = (ms: number) => localDateOf(ms, opts.timeZone) === today();

  async function read<T>(key: string, schema: z.ZodType<T>) {
    const row = await readMarketCache(db, key);
    if (!row) return null;
    try {
      const parsed = schema.safeParse(JSON.parse(row.payload));
      return parsed.success ? { value: parsed.data, fetchedAt: row.fetchedAt } : null;
    } catch {
      return null;
    }
  }

  /** Перший успішний провайдер; інакше — найінформативніша помилка (not_found важливіший). */
  async function firstOk<T extends { source: string }>(
    chain: MarketProvider[],
    call: (p: MarketProvider) => Promise<T>,
  ): Promise<T> {
    let worst: MarketError | null = null;
    for (const p of chain) {
      try {
        return await call(p);
      } catch (e) {
        const err = e instanceof MarketError ? e : new MarketError("network", String(e));
        // Пріоритет пояснення: not_found > збій провайдера > unsupported.
        const rank = (c: MarketErrorCode) => (c === "not_found" ? 2 : c === "unsupported" ? 0 : 1);
        if (!worst || rank(err.code) > rank(worst.code)) worst = err;
      }
    }
    throw worst ?? new MarketError("unsupported", "No provider for this request");
  }

  async function cached<T extends { source: string }>(
    key: string,
    schema: z.ZodType<T>,
    fresh: (fetchedAt: number) => boolean,
    load: () => Promise<T>,
    o: MarketOptions = {},
  ): Promise<MarketResult<T>> {
    const hit = await read(key, schema);
    const justFetched = hit !== null && opts.now().getTime() - hit.fetchedAt < minForce;
    if (hit && (o.force ? justFetched : fresh(hit.fetchedAt))) {
      return { ok: true, value: hit.value, fetchedAt: hit.fetchedAt, stale: false };
    }
    const failed = failedAt.get(key);
    const coolDown = failed && !o.force && opts.now().getTime() - failed.at < retryAfter;
    if (o.cacheOnly || coolDown) {
      if (hit)
        return {
          ok: true,
          value: hit.value,
          fetchedAt: hit.fetchedAt,
          stale: true,
          ...(failed ? { error: failed.code } : {}),
        };
      return { ok: false, error: failed?.code ?? "network", message: "No cached value" };
    }
    // Один запит на ключ одночасно (кілька екранів питають той самий символ).
    let p = inflight.get(key) as Promise<T> | undefined;
    if (!p) {
      p = load();
      inflight.set(key, p);
      p.finally(() => inflight.delete(key)).catch(() => {});
    }
    try {
      const value = await p;
      const fetchedAt = opts.now().getTime();
      await writeMarketCache(db, {
        key,
        payload: JSON.stringify(value),
        fetchedAt,
        source: value.source,
      });
      failedAt.delete(key);
      return { ok: true, value, fetchedAt, stale: false };
    } catch (e) {
      const code = errorCode(e);
      failedAt.set(key, { at: opts.now().getTime(), code });
      if (hit)
        return { ok: true, value: hit.value, fetchedAt: hit.fetchedAt, stale: true, error: code };
      return { ok: false, error: code, message: e instanceof Error ? e.message : String(e) };
    }
  }

  const chainFor = (asset: MarketAsset) =>
    asset === "crypto" ? opts.chains.crypto : opts.chains.security;

  const market: MarketData = {
    quote(symbol, asset = "security", o) {
      const s = symbol.trim().toUpperCase();
      return cached(
        cacheKeys.quote(asset, s),
        quoteSchema as z.ZodType<Quote>,
        fetchedToday,
        () => firstOk(chainFor(asset), (p) => p.quote(s, asset)),
        o,
      );
    },
    history(symbol, range, asset = "security", o) {
      const s = symbol.trim().toUpperCase();
      return cached(
        cacheKeys.history(asset, s, range),
        historySchema as z.ZodType<PriceHistory>,
        fetchedToday,
        () => firstOk(chainFor(asset), (p) => p.history(s, range, asset)),
        o,
      );
    },
    async fxRate(from, to, date, o) {
      const f = from.toUpperCase();
      const t = to.toUpperCase();
      // Курсу на майбутнє немає — беремо сьогоднішній (рядки порівнюються лексикографічно).
      const day = [date, today()].sort()[0] as string;
      if (f === t) {
        return {
          ok: true,
          value: { from: f, to: t, date: day, rate: "1", asOf: day, source: "identity" },
          fetchedAt: opts.now().getTime(),
          stale: false,
        };
      }
      if (isCrypto(f) || isCrypto(t)) return cryptoFx(f, t, day, o);
      const past = day < today();
      const r = await cached(
        cacheKeys.fx(f, t, day),
        fxSchema as z.ZodType<FxRate>,
        // Курс на минулу дату вже не зміниться; на сьогодні — оновлюємо раз на день.
        (at) => past || fetchedToday(at),
        () => firstOk(opts.chains.fx, (p) => p.fxRate(f, t, day)),
        o,
      );
      if (r.ok) return r;
      // Немає курсу на цю дату — найближчий раніший із кешу (чесно: stale, asOf — його дата).
      const older = (await listMarketCache(db, cacheKeys.fxPrefix(f, t))).find(
        (row) => row.key.slice(-10) <= day,
      );
      if (older) {
        try {
          const parsed = fxSchema.safeParse(JSON.parse(older.payload));
          if (parsed.success) {
            return {
              ok: true,
              value: parsed.data,
              fetchedAt: older.fetchedAt,
              stale: true,
              error: r.error,
            };
          }
        } catch {
          // битий рядок кешу — як відсутній
        }
      }
      return r;
    },
  };

  /** Крипта ↔ валюта: ціна монети в USD × курс USD → валюта (обернене — для «валюта → крипта»). */
  async function cryptoFx(
    from: string,
    to: string,
    date: string,
    o?: MarketOptions,
  ): Promise<MarketResult<FxRate>> {
    const coin = isCrypto(from) ? from : to;
    const other = coin === from ? to : from;
    const q = await market.quote(coin, "crypto", o);
    if (!q.ok) return q;
    const leg = await market.fxRate(q.value.currency, other, date, o);
    if (!leg.ok) return leg;
    const coinToOther = decToString(mulDec(parseDec(q.value.price), parseDec(leg.value.rate)));
    const rate = coin === from ? coinToOther : divDec("1", coinToOther, 12);
    return {
      ok: true,
      value: { from, to, date, rate, asOf: q.value.asOf, source: q.value.source },
      fetchedAt: Math.min(q.fetchedAt, leg.fetchedAt),
      stale: q.stale || leg.stale,
      ...(q.ok && q.error ? { error: q.error } : leg.error ? { error: leg.error } : {}),
    };
  }

  return market;
}

/**
 * `FinanceCtx.rates` поверх ринку: курс із кешу/мережі (зокрема застарілий — краще за відсутній),
 * null — курсу немає зовсім. Операції зберігають знімок курсу, тож історія не «пливе».
 */
export function ratesFromMarket(market: MarketData, fxSource: () => FxSource = () => "nbu") {
  return async (from: string, to: string, date: string): Promise<string | null> => {
    // Ручний курс: операції/підписки не підставляють ринковий (окрім тотожного).
    if (fxSource() === "manual") return from.toUpperCase() === to.toUpperCase() ? "1" : null;
    const r = await market.fxRate(from, to, date);
    return r.ok ? r.value.rate : null;
  };
}
