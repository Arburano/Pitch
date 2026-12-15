import { defineCommand } from "@study/commands";
import { z } from "zod";
import { accountsWithBalances } from "./catalog";
import { currencySchema, type FinanceCtx, readSettings, repos, timeZoneOf } from "./context";
import { DATE_RE, localDateOf } from "./dates";
import {
  type FxRate,
  HISTORY_RANGES,
  type MarketErrorCode,
  type MarketResult,
  type PriceHistory,
  type Quote,
} from "./market/types";
import { liveHoldings, marketAssetOf } from "./valuation";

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
