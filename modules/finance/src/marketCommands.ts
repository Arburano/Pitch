import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { accountsWithBalances } from "./catalog";
import { currencySchema, type FinanceCtx, readSettings, repos, timeZoneOf } from "./context";
import { DATE_RE, localDateOf } from "./dates";
import { FinanceError } from "./errors";
import {
  type FxRate,
  HISTORY_RANGES,
  type MarketErrorCode,
  type MarketResult,
  type PriceHistory,
  type Quote,
} from "./market/types";
import { converter, liveHoldings, marketAssetOf } from "./valuation";

const NO_MARKET = {
  ok: false as const,
  error: "unsupported" as const,
  message: "Market data is not available here",
};

const assetInput = z
  .enum(["security", "crypto"])
  .default("security")
  .describe("crypto goes to CoinGecko (then Yahoo), everything else to Yahoo");
const symbolInput = z
  .string()
  .trim()
  .min(1)
  .max(24)
  .transform((s) => s.toUpperCase());
const force = z.boolean().default(false).describe("ignore today's cache");

export const marketQuote = defineCommand({
  id: "finance.market.quote",
  summary: "Latest price of a ticker or coin (cached per day; stale cache when offline)",
  input: z.object({ symbol: symbolInput, asset: assetInput, force }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<MarketResult<Quote>> =>
    ctx.market ? ctx.market.quote(input.symbol, input.asset, { force: input.force }) : NO_MARKET,
});

export const marketHistory = defineCommand({
  id: "finance.market.history",
  summary: "Daily closing prices of a ticker or coin for 1m, 3m, 6m or 1y (cached per day)",
  input: z.object({
    symbol: symbolInput,
    range: z.enum(HISTORY_RANGES).default("6m"),
    asset: assetInput,
    force,
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<MarketResult<PriceHistory>> => {
    if (!ctx.market) return NO_MARKET;
    // Береться рік (один запит на символ на день) і обрізається до діапазону.
    const r = await ctx.market.history(input.symbol, "1y", input.asset, { force: input.force });
    if (!r.ok || input.range === "1y") return r;
    const days = { "1m": 30, "3m": 91, "6m": 182 }[input.range];
    const today = localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
    const from = new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return {
      ...r,
      value: {
        ...r.value,
        range: input.range,
        points: r.value.points.filter((p) => p.date >= from),
      },
    };
  },
});

export const marketFx = defineCommand({
  id: "finance.market.fx",
  summary: "Exchange rate from → to on a date (NBU official, Yahoo as a fallback; cached)",
  input: z.object({
    from: currencySchema,
    to: currencySchema.optional().describe("defaults to the base currency"),
    date: z.string().regex(DATE_RE, "YYYY-MM-DD").optional().describe("defaults to today"),
    force,
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<MarketResult<FxRate>> => {
    if (!ctx.market) return NO_MARKET;
    const to = input.to ?? (await readSettings(ctx)).baseCurrency;
    const date = input.date ?? localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
    return ctx.market.fxRate(input.from, to, date, { force: input.force });
  },
});

export interface ConvertResult {
  from: string;
  to: string;
  /** Сума в `to` за курсом дня; null — курсу немає (або джерело курсу — «вручну»). */
  minor: number | null;
}

export const marketConvert = defineCommand({
  id: "finance.market.convert",
  summary: "Convert an amount between currencies at the day's rate (null when no rate is known)",
  input: z.object({
    amountMinor: z.number().int(),
    from: currencySchema,
    to: currencySchema.optional().describe("defaults to the base currency"),
    date: z.string().regex(DATE_RE, "YYYY-MM-DD").optional().describe("defaults to today"),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<ConvertResult> => {
    const to = input.to ?? (await readSettings(ctx)).baseCurrency;
    const date = input.date ?? localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
    const convert = await converter(ctx, date, "enter the amount");
    try {
      return { from: input.from, to, minor: await convert(input.amountMinor, input.from, to) };
    } catch (e) {
      if (e instanceof FinanceError) return { from: input.from, to, minor: null };
      throw e;
    }
  },
});

export interface RefreshResult {
  /** Скільки значень отримано свіжими. */
  refreshed: number;
  /** Що не вдалося (лишився кеш або нічого). */
  failed: { what: string; error: MarketErrorCode }[];
  at: number;
  available: boolean;
}

/**
 * Оновити котирування й річну історію всіх позицій і курси всіх валют (рахунки, позиції,
 * підписки) до базової. Без `force` — лише те, чого ще немає в кеші сьогодні.
 */
export const marketRefresh = defineCommand({
  id: "finance.market.refresh",
  summary:
    "Refresh quotes and history of all holdings and exchange rates of used currencies (pull to refresh)",
  input: z.object({ force: z.boolean().default(true) }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<RefreshResult> => {
    const at = ctx.now().getTime();
    if (!ctx.market) return { refreshed: 0, failed: [], at, available: false };
    const market = ctx.market;
    const o = { force: input.force };
    const { baseCurrency: base } = await readSettings(ctx);
    const today = localDateOf(at, timeZoneOf(ctx));
    let refreshed = 0;
    const failed: RefreshResult["failed"] = [];
    const note = (what: string, r: MarketResult<unknown>) => {
      if (r.ok && !r.stale) refreshed += 1;
      else failed.push({ what, error: r.ok ? (r.error ?? "network") : r.error });
    };
    const currencies = new Set<string>();
    const seen = new Set<string>();
    await Promise.all(
      (await liveHoldings(ctx)).map(async (h) => {
        const asset = marketAssetOf(h);
        const key = `${asset}:${h.symbol}`;
        if (seen.has(key)) return;
        seen.add(key);
        const q = await market.quote(h.symbol, asset, o);
        note(h.symbol, q);
        if (q.ok) currencies.add(q.value.currency);
        note(`${h.symbol} history`, await market.history(h.symbol, "1y", asset, o));
      }),
    );
    for (const a of await accountsWithBalances(ctx, false)) currencies.add(a.currency);
    for (const s of await repos(ctx).subs.list()) if (s.active) currencies.add(s.currency);
    currencies.delete(base);
    for (const c of [...currencies].sort()) {
      note(`${c}/${base}`, await market.fxRate(c, base, today, o));
    }
    return { refreshed, failed, at, available: true };
  },
});

export interface MarketCacheStatus {
  /** Ринок доступний на цьому пристрої (у Tauri — так, без `ctx.market` — ні). */
  available: boolean;
  entries: number;
  /** Мс UTC останнього успішного запиту в мережу; null — кеш порожній. */
  lastFetchedAt: number | null;
  /** Скільки значень від кожного джерела (nbu, yahoo, coingecko…). */
  sources: Record<string, number>;
}

export const marketCacheStatus = defineCommand({
  id: "finance.market.cache.status",
  summary: "Market cache on this device: entries, last refresh and sources",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: FinanceCtx): Promise<MarketCacheStatus> => {
    const { finMarketCache } = schema;
    const rows = await ctx.store.db
      .select({
        source: finMarketCache.source,
        n: sql<number>`count(*)`,
        last: sql<number | null>`max(${finMarketCache.fetchedAt})`,
      })
      .from(finMarketCache)
      .groupBy(finMarketCache.source)
      .all();
    const sources: Record<string, number> = {};
    let entries = 0;
    let lastFetchedAt: number | null = null;
    for (const r of rows) {
      sources[r.source] = Number(r.n);
      entries += Number(r.n);
      if (r.last !== null && (lastFetchedAt === null || Number(r.last) > lastFetchedAt)) {
        lastFetchedAt = Number(r.last);
      }
    }
    return { available: Boolean(ctx.market), entries, lastFetchedAt, sources };
  },
});

export const marketCacheClear = defineCommand({
  id: "finance.market.cache.clear",
  summary: "Clear the local market cache (quotes, history, FX); next reads go to the network",
  input: z.object({}),
  mutates: true,
  run: async (_input, ctx: FinanceCtx): Promise<{ removed: number }> => {
    const { finMarketCache } = schema;
    const before = await ctx.store.db
      .select({ n: sql<number>`count(*)` })
      .from(finMarketCache)
      .get();
    // Локальна таблиця пристрою (не синхронізується) — фізичне видалення.
    await ctx.store.db.delete(finMarketCache);
    return { removed: Number(before?.n ?? 0) };
  },
});
