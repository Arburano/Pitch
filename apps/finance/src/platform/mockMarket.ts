import type { HttpGet } from "@study/finance-module";

/**
 * Фікстури ринку для браузерного демо: відповіді у форматі НБУ, Yahoo chart і CoinGecko,
 * згенеровані детерміновано від сьогоднішньої дати. Мережі немає — URL лише розбирається.
 * Так демо проходить той самий шлях, що й Tauri: провайдери → zod → кеш на день.
 */

/** Офіційні курси демо (₴ за одиницю) — ті самі, що були фіксованими в F7. */
const NBU: Record<string, number> = { USD: 41.5, EUR: 45.2, PLN: 10.4, GBP: 52.6 };

interface DemoTicker {
  name: string;
  currency: string;
  price: number;
  /** Річний дрейф і денна волатильність ціни для генератора. */
  drift: number;
  vol: number;
}

const TICKERS: Record<string, DemoTicker> = {
  VOO: { name: "Vanguard S&P 500 ETF", currency: "USD", price: 520, drift: 0.14, vol: 0.009 },
  AAPL: { name: "Apple Inc.", currency: "USD", price: 273.4, drift: 0.1, vol: 0.015 },
  BND: {
    name: "Vanguard Total Bond Market ETF",
    currency: "USD",
    price: 73.1,
    drift: 0.02,
    vol: 0.003,
  },
  VXUS: {
    name: "Vanguard Total International Stock ETF",
    currency: "USD",
    price: 68.2,
    drift: 0.08,
    vol: 0.008,
  },
  MSFT: { name: "Microsoft Corporation", currency: "USD", price: 482.6, drift: 0.12, vol: 0.013 },
  "BTC-USD": { name: "Bitcoin USD", currency: "USD", price: 45_160, drift: 0.3, vol: 0.03 },
  "ETH-USD": { name: "Ethereum USD", currency: "USD", price: 1_387.45, drift: 0.2, vol: 0.035 },
};
const COINS: Record<string, string> = { bitcoin: "BTC-USD", ethereum: "ETH-USD" };

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const DAY = 86_400_000;
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Денні ціни за `days` днів до сьогодні (остання — поточна ціна тикера). */
export function demoSeries(symbol: string, days: number, now = Date.now()): [number, number][] {
  const t = TICKERS[symbol];
  if (!t) return [];
  const rand = rng(hash(symbol));
  const today = Math.floor(now / DAY) * DAY + 14 * 3_600_000;
  // Ідемо назад від поточної ціни: кожен крок — дрейф + шум.
  const out: [number, number][] = [[today, t.price]];
  let p = t.price;
  for (let i = 1; i < days; i++) {
    const step = t.drift / 365 + (rand() - 0.5) * 2 * t.vol;
    p = p / (1 + step);
    out.push([today - i * DAY, p]);
  }
  return out.reverse().map(([ms, v]) => [ms, round(v, t.price > 1000 ? 2 : 4)]);
}

const ok = (body: unknown) => ({ status: 200, body: JSON.stringify(body) });
const RANGE_DAYS: Record<string, number> = { "1d": 2, "1mo": 31, "3mo": 92, "6mo": 183, "1y": 366 };

function yahooChart(symbol: string, range: string, now: number) {
  if (symbol.endsWith("=X")) {
    const cc = symbol.slice(0, 3);
    const rate = NBU[cc];
    if (!rate || symbol.slice(3, 6) !== "UAH") return null;
    return {
      meta: {
        currency: "UAH",
        symbol,
        regularMarketPrice: rate * 1.004,
        regularMarketTime: now / 1000,
      },
    };
  }
  const t = TICKERS[symbol];
  if (!t) return null;
  const series = demoSeries(symbol, RANGE_DAYS[range] ?? 2, now).filter(
    // Біржа не торгує у вихідні (крипта — щодня).
    ([ms]) => symbol.endsWith("-USD") || ![0, 6].includes(new Date(ms).getUTCDay()),
  );
  const last = series.at(-1)?.[1] ?? t.price;
  const prev = series.at(-2)?.[1] ?? t.price;
  return {
    meta: {
      currency: t.currency,
      symbol,
      regularMarketPrice: last,
      chartPreviousClose: prev,
      regularMarketTime: Math.floor(now / 1000) - 3600,
      gmtoffset: 0,
      longName: t.name,
      shortName: t.name,
    },
    timestamp: series.map(([ms]) => Math.floor(ms / 1000)),
    indicators: { quote: [{ close: series.map(([, v]) => v) }] },
  };
}

/** `HttpGet` демо: розбирає URL провайдера й відповідає фікстурою (затримка — як у мережі). */
export function mockMarketHttp(opts: { latencyMs?: number; now?: () => number } = {}): HttpGet {
  const now = opts.now ?? (() => Date.now());
  return async (raw) => {
    await new Promise((r) => setTimeout(r, opts.latencyMs ?? 250));
    const url = new URL(raw);
    if (url.hostname === "bank.gov.ua") {
      const cc = url.searchParams.get("valcode") ?? "";
      const date = url.searchParams.get("date") ?? "";
      const rate = NBU[cc];
      if (!rate) return ok([]);
      return ok([
        {
          r030: 0,
          txt: cc,
          rate,
          cc,
          exchangedate: `${date.slice(6, 8)}.${date.slice(4, 6)}.${date.slice(0, 4)}`,
        },
      ]);
    }
    if (url.hostname === "query1.finance.yahoo.com") {
      const symbol = decodeURIComponent(url.pathname.split("/").at(-1) ?? "");
      const result = yahooChart(symbol, url.searchParams.get("range") ?? "1d", now());
      if (!result) {
        return {
          status: 404,
          body: JSON.stringify({
            chart: {
              result: null,
              error: { code: "Not Found", description: "No data found, symbol may be delisted" },
            },
          }),
        };
      }
      return ok({ chart: { result: [result], error: null } });
    }
    if (url.hostname === "api.coingecko.com") {
      if (url.pathname.endsWith("/simple/price")) {
        const out: Record<string, unknown> = {};
        for (const id of (url.searchParams.get("ids") ?? "").split(",")) {
          const symbol = COINS[id];
          if (!symbol) continue;
          const s = demoSeries(symbol, 2, now());
          const [prev, last] = [s[0]?.[1] ?? 0, s[1]?.[1] ?? 0];
          out[id] = {
            usd: last,
            usd_24h_change: ((last - prev) / prev) * 100,
            last_updated_at: Math.floor(now() / 1000) - 600,
          };
        }
        return ok(out);
      }
      const id = url.pathname.split("/").at(-2) ?? "";
      const symbol = COINS[id];
      if (!symbol) return { status: 404, body: JSON.stringify({ error: "coin not found" }) };
      const days = Number(url.searchParams.get("days") ?? "30");
      return ok({ prices: demoSeries(symbol, days + 1, now()) });
    }
    throw new TypeError(`Demo has no fixture for ${url.hostname}`);
  };
}
