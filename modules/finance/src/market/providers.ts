import { z } from "zod";
import {
  changeBp,
  decToString,
  divDec,
  isPositiveDecimal,
  numberToDecimal,
  parseDec,
} from "../decimal";
import {
  type FxRate,
  type HistoryRange,
  type HttpGet,
  type MarketAsset,
  MarketError,
  type MarketProvider,
  type PriceHistory,
  type PricePoint,
  type Quote,
} from "./types";

/** Хости провайдерів — їх і лише їх дозволяє scope plugin-http (apps/finance/src-tauri/capabilities). */
export const MARKET_HOSTS = {
  nbu: "https://bank.gov.ua",
  yahoo: "https://query1.finance.yahoo.com",
  coingecko: "https://api.coingecko.com",
} as const;

const PRICE_SCALE = 6;
const RATE_SCALE = 6;

async function getJson(http: HttpGet, url: string, what: string): Promise<unknown> {
  let res: { status: number; body: string };
  try {
    res = await http(url);
  } catch (e) {
    throw new MarketError("network", `${what}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (res.status === 429) throw new MarketError("throttled", `${what}: rate limited (429)`);
  let json: unknown;
  try {
    json = JSON.parse(res.body);
  } catch {
    if (res.status === 404) throw new MarketError("not_found", `${what}: not found`);
    throw new MarketError("bad_response", `${what}: HTTP ${res.status}, not JSON`);
  }
  if (res.status === 404) return { __notFound: true, json };
  if (res.status < 200 || res.status >= 300) {
    throw new MarketError("bad_response", `${what}: HTTP ${res.status}`);
  }
  return json;
}

const isNotFound = (j: unknown) =>
  typeof j === "object" && j !== null && (j as { __notFound?: boolean }).__notFound === true;

const parseOr = <T>(schema: z.ZodType<T>, json: unknown, what: string): T => {
  const r = schema.safeParse(json);
  if (!r.success) throw new MarketError("bad_response", `${what}: unexpected response shape`);
  return r.data;
};

const isoFromSeconds = (s: number) => new Date(s * 1000).toISOString();
const compactDate = (date: string) => date.replaceAll("-", "");

// ── НБУ: офіційний курс гривні (без ключа) ───────────────────────────────────

const nbuSchema = z.array(
  z.object({
    cc: z.string(),
    rate: z.number(),
    exchangedate: z.string().regex(/^\d{2}\.\d{2}\.\d{4}$/),
  }),
);

/**
 * НБУ дає лише «X → UAH». Інші пари — через гривню: X→Y = (X→UAH) / (Y→UAH).
 * https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=USD&date=YYYYMMDD&json
 */
export function nbuProvider(http: HttpGet): MarketProvider {
  const toUah = async (cc: string, date: string): Promise<{ rate: string; asOf: string }> => {
    if (cc === "UAH") return { rate: "1", asOf: date };
    if (!/^[A-Z]{3}$/.test(cc)) throw new MarketError("unsupported", `NBU: no rate for ${cc}`);
    const url = `${MARKET_HOSTS.nbu}/NBUStatService/v1/statdirectory/exchange?valcode=${cc}&date=${compactDate(date)}&json`;
    const json = await getJson(http, url, `NBU ${cc}`);
    if (isNotFound(json)) throw new MarketError("not_found", `NBU: no rate for ${cc}`);
    const rows = parseOr(nbuSchema, json, `NBU ${cc}`);
    const row = rows.find((r) => r.cc === cc);
    const rate = row ? numberToDecimal(row.rate, RATE_SCALE) : null;
    if (!row || !rate) throw new MarketError("not_found", `NBU: no rate for ${cc} on ${date}`);
    const [d, m, y] = row.exchangedate.split(".");
    return { rate, asOf: `${y}-${m}-${d}` };
  };
  const unsupported = () => {
    throw new MarketError("unsupported", "NBU has only exchange rates");
  };
  return {
    id: "nbu",
    label: "НБУ",
    quote: async () => unsupported(),
    history: async () => unsupported(),
    async fxRate(from, to, date): Promise<FxRate> {
      if (from !== "UAH" && to !== "UAH" && from === to) {
        return { from, to, date, rate: "1", asOf: date, source: "nbu" };
      }
      const a = await toUah(from, date);
      const b = await toUah(to, date);
      const rate = to === "UAH" ? a.rate : divDec(a.rate, b.rate, 10);
      const asOf = from === "UAH" ? b.asOf : a.asOf;
      return { from, to, date, rate, asOf, source: "nbu" };
    },
  };
}

// ── Yahoo Finance (неофіційний chart API, без ключа) ─────────────────────────

const yahooSchema = z.object({
  chart: z.object({
    result: z
      .array(
        z.object({
          meta: z.object({
            currency: z.string().nullish(),
            symbol: z.string(),
            regularMarketPrice: z.number().nullish(),
            chartPreviousClose: z.number().nullish(),
            previousClose: z.number().nullish(),
            regularMarketTime: z.number().nullish(),
            gmtoffset: z.number().nullish(),
            longName: z.string().nullish(),
            shortName: z.string().nullish(),
          }),
          timestamp: z.array(z.number()).nullish(),
          indicators: z
            .object({
              quote: z.array(z.object({ close: z.array(z.number().nullable()).nullish() })),
            })
            .nullish(),
        }),
      )
      .nullable(),
    error: z.object({ code: z.string(), description: z.string().nullish() }).nullish(),
  }),
});

const YAHOO_RANGE: Record<HistoryRange, string> = {
  "1m": "1mo",
  "3m": "3mo",
  "6m": "6mo",
  "1y": "1y",
};

/** Крипта на Yahoo — пари до долара: BTC → BTC-USD. */
const yahooSymbol = (symbol: string, asset: MarketAsset) =>
  asset === "crypto" && !symbol.includes("-") ? `${symbol}-USD` : symbol;

/** Біржі в дрібних одиницях: пенси (GBp), центи (ZAc), агорот (ILA) → основна валюта, ціна / 100. */
const MINOR_QUOTES: Readonly<Record<string, string>> = {
  GBp: "GBP",
  GBX: "GBP",
  ZAc: "ZAR",
  ILA: "ILS",
};

function yahooMoney(
  currency: string,
  price: string | null,
): { currency: string; price: string | null } {
  const major = MINOR_QUOTES[currency];
  if (!major) return { currency: currency.toUpperCase(), price };
  return { currency: major, price: price ? divDec(price, "100", PRICE_SCALE + 2) : null };
}

export function yahooProvider(http: HttpGet): MarketProvider {
  const chart = async (symbol: string, range: string) => {
    const url = `${MARKET_HOSTS.yahoo}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
    const json = await getJson(http, url, `Yahoo ${symbol}`);
    const notFound = isNotFound(json);
    const data = parseOr(
      yahooSchema,
      notFound ? (json as { json: unknown }).json : json,
      `Yahoo ${symbol}`,
    );
    const result = data.chart.result?.[0];
    if (!result) {
      throw new MarketError(
        notFound || data.chart.error?.code === "Not Found" ? "not_found" : "bad_response",
        `Yahoo: ${data.chart.error?.description ?? `no data for ${symbol}`}`,
      );
    }
    return result;
  };
  return {
    id: "yahoo",
    label: "Yahoo Finance",
    async quote(symbol, asset): Promise<Quote> {
      const r = await chart(yahooSymbol(symbol, asset), "1d");
      const m = r.meta;
      if (!m.currency) throw new MarketError("bad_response", `Yahoo: no currency for ${symbol}`);
      const { currency, price } = yahooMoney(
        m.currency,
        numberToDecimal(m.regularMarketPrice, PRICE_SCALE),
      );
      if (!price) throw new MarketError("bad_response", `Yahoo: no price for ${symbol}`);
      const prevClose = yahooMoney(
        m.currency,
        numberToDecimal(m.chartPreviousClose ?? m.previousClose, PRICE_SCALE),
      ).price;
      return {
        symbol,
        name: m.longName ?? m.shortName ?? null,
        currency,
        price,
        prevClose,
        changeBp: prevClose ? changeBp(price, prevClose) : null,
        asOf: m.regularMarketTime ? isoFromSeconds(m.regularMarketTime) : new Date().toISOString(),
        source: "yahoo",
      };
    },
    async history(symbol, range, asset): Promise<PriceHistory> {
      const r = await chart(yahooSymbol(symbol, asset), YAHOO_RANGE[range]);
      const closes = r.indicators?.quote[0]?.close ?? [];
      const offset = r.meta.gmtoffset ?? 0;
      const byDate = new Map<string, string>();
      const cur = r.meta.currency ?? "";
      (r.timestamp ?? []).forEach((ts, i) => {
        const close = yahooMoney(cur, numberToDecimal(closes[i], PRICE_SCALE)).price;
        // Порожні дні (null) пропускаємо: графік з'єднає сусідні точки.
        if (close) byDate.set(new Date((ts + offset) * 1000).toISOString().slice(0, 10), close);
      });
      const points = [...byDate].map(([date, close]) => ({ date, close })).sort(byDate_);
      if (!r.meta.currency || points.length === 0) {
        throw new MarketError("bad_response", `Yahoo: no history for ${symbol}`);
      }
      return {
        symbol,
        currency: yahooMoney(r.meta.currency, null).currency,
        range,
        points,
        asOf: r.meta.regularMarketTime
          ? isoFromSeconds(r.meta.regularMarketTime)
          : new Date().toISOString(),
        source: "yahoo",
      };
    },
    async fxRate(from, to, date): Promise<FxRate> {
      // Запасне джерело: поточний курс пари (дата курсу — з котирування, чесно в asOf).
      const r = await chart(`${from}${to}=X`, "1d");
      const rate = numberToDecimal(r.meta.regularMarketPrice, RATE_SCALE);
      if (!rate) throw new MarketError("bad_response", `Yahoo: no rate for ${from}/${to}`);
      return {
        from,
        to,
        date,
        rate,
        asOf: r.meta.regularMarketTime
          ? isoFromSeconds(r.meta.regularMarketTime)
          : new Date().toISOString(),
        source: "yahoo",
      };
    },
  };
}

const byDate_ = (a: PricePoint, b: PricePoint) => a.date.localeCompare(b.date);

// ── CoinGecko (безкоштовний публічний API, без ключа) ───────────────────────

/** Тікер → id CoinGecko. Інші монети — через Yahoo (`<TICKER>-USD`). */
export const COINGECKO_IDS: Readonly<Record<string, { id: string; name: string }>> = {
  BTC: { id: "bitcoin", name: "Bitcoin" },
  ETH: { id: "ethereum", name: "Ethereum" },
  USDT: { id: "tether", name: "Tether" },
  USDC: { id: "usd-coin", name: "USD Coin" },
  SOL: { id: "solana", name: "Solana" },
  TON: { id: "the-open-network", name: "Toncoin" },
  BNB: { id: "binancecoin", name: "BNB" },
  XRP: { id: "ripple", name: "XRP" },
  ADA: { id: "cardano", name: "Cardano" },
  DOGE: { id: "dogecoin", name: "Dogecoin" },
};

const cgSimpleSchema = z.record(
  z.string(),
  z.object({
    usd: z.number(),
    usd_24h_change: z.number().nullish(),
    last_updated_at: z.number().nullish(),
  }),
);

const cgChartSchema = z.object({ prices: z.array(z.tuple([z.number(), z.number()])) });

const CG_DAYS: Record<HistoryRange, number> = { "1m": 30, "3m": 90, "6m": 180, "1y": 365 };

export function coingeckoProvider(http: HttpGet): MarketProvider {
  const coin = (symbol: string, asset: MarketAsset) => {
    const c = asset === "crypto" ? COINGECKO_IDS[symbol] : undefined;
    if (!c) throw new MarketError("unsupported", `CoinGecko: ${symbol} is not mapped`);
    return c;
  };
  return {
    id: "coingecko",
    label: "CoinGecko",
    async quote(symbol, asset): Promise<Quote> {
      const c = coin(symbol, asset);
      const url = `${MARKET_HOSTS.coingecko}/api/v3/simple/price?ids=${c.id}&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`;
      const json = await getJson(http, url, `CoinGecko ${symbol}`);
      if (isNotFound(json)) throw new MarketError("not_found", `CoinGecko: ${symbol} not found`);
      const row = parseOr(cgSimpleSchema, json, `CoinGecko ${symbol}`)[c.id];
      const price = row ? numberToDecimal(row.usd, PRICE_SCALE) : null;
      if (!row || !price) throw new MarketError("not_found", `CoinGecko: no price for ${symbol}`);
      const change = row.usd_24h_change;
      return {
        symbol,
        name: c.name,
        currency: "USD",
        price,
        prevClose: null,
        changeBp:
          typeof change === "number" && Number.isFinite(change) ? Math.round(change * 100) : null,
        asOf: row.last_updated_at ? isoFromSeconds(row.last_updated_at) : new Date().toISOString(),
        source: "coingecko",
      };
    },
    async history(symbol, range, asset): Promise<PriceHistory> {
      const c = coin(symbol, asset);
      const url = `${MARKET_HOSTS.coingecko}/api/v3/coins/${c.id}/market_chart?vs_currency=usd&days=${CG_DAYS[range]}&interval=daily`;
      const json = await getJson(http, url, `CoinGecko ${symbol}`);
      if (isNotFound(json)) throw new MarketError("not_found", `CoinGecko: ${symbol} not found`);
      const { prices } = parseOr(cgChartSchema, json, `CoinGecko ${symbol}`);
      const byDate = new Map<string, string>();
      for (const [ms, p] of prices) {
        const close = numberToDecimal(p, PRICE_SCALE);
        if (close && Number.isFinite(ms))
          byDate.set(new Date(ms).toISOString().slice(0, 10), close);
      }
      const points = [...byDate].map(([date, close]) => ({ date, close })).sort(byDate_);
      if (points.length === 0)
        throw new MarketError("bad_response", `CoinGecko: no history for ${symbol}`);
      const last = prices.at(-1)?.[0];
      return {
        symbol,
        currency: "USD",
        range,
        points,
        asOf: last ? new Date(last).toISOString() : new Date().toISOString(),
        source: "coingecko",
      };
    },
    fxRate: async () => {
      throw new MarketError("unsupported", "CoinGecko: use NBU or Yahoo for exchange rates");
    },
  };
}

/** Підпис джерела для людини (рядок «Дані на … · <джерело> · кеш на день»). */
export const SOURCE_LABELS: Readonly<Record<string, string>> = {
  nbu: "НБУ",
  yahoo: "Yahoo Finance",
  coingecko: "CoinGecko",
  demo: "Demo",
  manual: "—",
};

/** Перевірка, що рядок курсу/ціни придатний (для значень із кешу). */
export const validPrice = (s: unknown): s is string =>
  typeof s === "string" && isPositiveDecimal(s);

/** Ціна з кешу у вигляді десяткового рядка (без хвостових нулів). */
export const tidy = (s: string) => decToString(parseDec(s));
