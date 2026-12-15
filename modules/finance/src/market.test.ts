import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listMarketCache, openStore, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { describe, expect, it } from "vitest";
import {
  changeBp,
  coingeckoProvider,
  createMarketData,
  defaultChains,
  divDec,
  type HttpGet,
  MarketError,
  mulToMinor,
  nbuProvider,
  normalizeDecimal,
  numberToDecimal,
  ratesFromMarket,
  yahooProvider,
} from "./index";

const FIX = join(import.meta.dirname, "market", "fixtures");
const fixture = (name: string) => readFileSync(join(FIX, name), "utf8");

/** Записані відповіді провайдерів за шаблонами URL; невідомий URL — «мережа недоступна». */
function recorded(routes: [RegExp, number, string][]) {
  const calls: string[] = [];
  let offline = false;
  const http: HttpGet = async (url) => {
    calls.push(url);
    if (offline) throw new TypeError("Failed to fetch");
    for (const [re, status, file] of routes) {
      if (re.test(url))
        return {
          status,
          body: file.startsWith("{") || file.startsWith("[") ? file : fixture(file),
        };
    }
    throw new TypeError(`no fixture for ${url}`);
  };
  return { http, calls, setOffline: (v: boolean) => (offline = v) };
}

const ROUTES: [RegExp, number, string][] = [
  [/bank\.gov\.ua.*valcode=USD/, 200, "nbu-usd.json"],
  [/bank\.gov\.ua.*valcode=EUR/, 200, "nbu-eur.json"],
  [/bank\.gov\.ua.*valcode=XYZ/, 200, "nbu-unknown.json"],
  [/finance\.yahoo\.com\/v8\/finance\/chart\/VOO\?range=1d/, 200, "yahoo-quote-voo.json"],
  [/finance\.yahoo\.com\/v8\/finance\/chart\/AAPL\?range=1y/, 200, "yahoo-history-aapl.json"],
  [/finance\.yahoo\.com\/v8\/finance\/chart\/USDUAH%3DX/, 200, "yahoo-fx-usduah.json"],
  [/finance\.yahoo\.com\/v8\/finance\/chart\/ZZZZ/, 404, "yahoo-notfound.json"],
  [/coingecko\.com\/api\/v3\/simple\/price\?ids=bitcoin/, 200, "coingecko-simple.json"],
  [/coingecko\.com\/api\/v3\/coins\/bitcoin\/market_chart/, 200, "coingecko-chart-btc.json"],
];

describe("decimal math", () => {
  it("multiplies exactly and rounds once (banker's)", () => {
    expect(mulToMinor(["3", "637.802"], "USD")).toBe(191_341); // 1913.406 → 1913.41
    expect(mulToMinor(["0.031", "45160", "45.2412"], "UAH")).toBe(6_333_587); // 63335.86...
    // Половина — до парного: 0.125 → 0.12, 0.135 → 0.14.
    expect(mulToMinor(["0.5", "0.25"], "USD")).toBe(12);
    expect(mulToMinor(["0.5", "0.27"], "USD")).toBe(14);
    expect(mulToMinor(["2", "1.5"], "BTC")).toBe(300_000_000);
  });
  it("divides, normalizes and computes change", () => {
    expect(divDec("45.2412", "48.9931")).toBe("0.9234198285");
    expect(divDec("1", "3", 4)).toBe("0.3333");
    expect(normalizeDecimal(" 1,50 ")).toBe("1.5");
    expect(changeBp("637.802", "641.02")).toBe(-50);
    expect(changeBp("110", "100")).toBe(1000);
    expect(numberToDecimal(512.3400268554688, 6)).toBe("512.340027");
    expect(numberToDecimal(1e-7, 8)).toBe("0.0000001");
    expect(numberToDecimal(Number.NaN)).toBeNull();
    expect(numberToDecimal(0)).toBeNull();
  });
});

describe("providers (recorded responses)", () => {
  it("NBU: official UAH rate and cross rates through UAH", async () => {
    const { http, calls } = recorded(ROUTES);
    const nbu = nbuProvider(http);
    const usd = await nbu.fxRate("USD", "UAH", "2026-12-14");
    expect(usd).toMatchObject({ rate: "45.2412", asOf: "2026-12-14", source: "nbu" });
    expect(calls[0]).toContain("valcode=USD&date=20261214&json");
    const uahUsd = await nbu.fxRate("UAH", "USD", "2026-12-14");
    expect(uahUsd.rate).toBe("0.0221037461");
    const eurUsd = await nbu.fxRate("EUR", "USD", "2026-12-14");
    expect(eurUsd.rate).toBe("1.0829310452");
    await expect(nbu.fxRate("XYZ", "UAH", "2026-12-14")).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(nbu.quote("VOO", "security")).rejects.toMatchObject({ code: "unsupported" });
  });

  it("Yahoo: quote with name and day change, history without null days, not found", async () => {
    const { http } = recorded(ROUTES);
    const y = yahooProvider(http);
    const q = await y.quote("VOO", "security");
    expect(q).toMatchObject({
      symbol: "VOO",
      name: "Vanguard S&P 500 ETF",
      currency: "USD",
      price: "637.802",
      prevClose: "641.02",
      changeBp: -50,
      source: "yahoo",
    });
    expect(q.asOf).toBe(new Date(1797350329 * 1000).toISOString());
    const h = await y.history("AAPL", "1y", "security");
    expect(h.currency).toBe("USD");
    expect(h.points).toHaveLength(29); // 30 днів, один із close = null
    expect(h.points.map((p) => p.date)).toEqual([...h.points.map((p) => p.date)].sort());
    const fx = await y.fxRate("USD", "UAH", "2026-12-14");
    expect(fx).toMatchObject({ rate: "45.3354", source: "yahoo" });
    await expect(y.quote("ZZZZNOPE", "security")).rejects.toMatchObject({ code: "not_found" });
  });

  it("Yahoo: pence-quoted LSE prices become pounds", async () => {
    const body = JSON.stringify({
      chart: {
        result: [
          {
            meta: {
              currency: "GBp",
              symbol: "VUSA.L",
              regularMarketPrice: 9512.5,
              chartPreviousClose: 9500,
              regularMarketTime: 1797350329,
            },
          },
        ],
        error: null,
      },
    });
    const q = await yahooProvider(async () => ({ status: 200, body })).quote("VUSA.L", "security");
    expect(q).toMatchObject({ currency: "GBP", price: "95.125", prevClose: "95" });
  });

  it("CoinGecko: price in USD with 24h change; unmapped coins are unsupported", async () => {
    const { http } = recorded(ROUTES);
    const cg = coingeckoProvider(http);
    const q = await cg.quote("BTC", "crypto");
    expect(q).toMatchObject({ currency: "USD", price: "45160", changeBp: -382, name: "Bitcoin" });
    const h = await cg.history("BTC", "1m", "crypto");
    expect(h.points.length).toBeGreaterThan(20);
    await expect(cg.quote("PEPE", "crypto")).rejects.toMatchObject({ code: "unsupported" });
    await expect(cg.quote("BTC", "security")).rejects.toMatchObject({ code: "unsupported" });
  });

  it("defensive parsing: odd shapes are bad_response, 429 is throttled", async () => {
    const y = yahooProvider(async () => ({
      status: 200,
      body: '{"chart":{"result":[{"meta":{}}]}}',
    }));
    await expect(y.quote("VOO", "security")).rejects.toBeInstanceOf(MarketError);
    const nbu = nbuProvider(async () => ({ status: 200, body: '{"oops":1}' }));
    await expect(nbu.fxRate("USD", "UAH", "2026-12-14")).rejects.toMatchObject({
      code: "bad_response",
    });
    const cg = coingeckoProvider(async () => ({ status: 429, body: "Throttled" }));
    await expect(cg.quote("BTC", "crypto")).rejects.toMatchObject({ code: "throttled" });
  });
});

async function harness(routes = ROUTES) {
  let now = Date.parse("2026-12-14T10:00:00Z");
  const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const rec = recorded(routes);
  const market = createMarketData({
    store,
    chains: defaultChains(rec.http),
    now: () => new Date(now),
    timeZone: "Europe/Kyiv",
  });
  return {
    store,
    market,
    ...rec,
    setNow: (iso: string) => {
      now = Date.parse(iso);
    },
  };
}

describe("market cache (fin_market_cache, per calendar day)", () => {
  it("fetches once a day per symbol, then serves the cache", async () => {
    const h = await harness();
    const a = await h.market.quote("voo");
    expect(a).toMatchObject({ ok: true, stale: false });
    const b = await h.market.quote("VOO");
    expect(b.ok && b.value.price).toBe("637.802");
    expect(h.calls).toHaveLength(1);
    // Наступний день — знову мережа.
    h.setNow("2026-12-15T09:00:00Z");
    await h.market.quote("VOO");
    expect(h.calls).toHaveLength(2);
    // force — ще раз, але не частіше ніж раз на хвилину.
    await h.market.quote("VOO", "security", { force: true });
    expect(h.calls).toHaveLength(2);
    h.setNow("2026-12-15T09:05:00Z");
    await h.market.quote("VOO", "security", { force: true });
    expect(h.calls).toHaveLength(3);
  });

  it("offline: last cached value with its date and a stale flag; nothing cached → ok:false", async () => {
    const h = await harness();
    await h.market.quote("VOO");
    h.setNow("2026-12-16T09:00:00Z");
    h.setOffline(true);
    const r = await h.market.quote("VOO");
    expect(r).toMatchObject({ ok: true, stale: true, error: "network" });
    expect(r.ok && r.fetchedAt).toBe(Date.parse("2026-12-14T10:00:00Z"));
    const none = await h.market.quote("AAPL");
    expect(none).toMatchObject({ ok: false, error: "network" });
    // Після збою — пауза: мережу не смикаємо на кожне читання.
    const before = h.calls.length;
    await h.market.quote("AAPL");
    expect(h.calls.length).toBe(before);
  });

  it("not found is reported, not thrown", async () => {
    const h = await harness();
    expect(await h.market.quote("ZZZZNOPE")).toMatchObject({ ok: false, error: "not_found" });
  });

  it("fx: NBU first; Yahoo when NBU fails; past dates never refetched; older date as stale", async () => {
    const h = await harness([
      [/bank\.gov\.ua.*valcode=USD/, 500, '{"error":1}'],
      ...ROUTES.filter(([re]) => !String(re).includes("bank")),
    ]);
    const r = await h.market.fxRate("USD", "UAH", "2026-12-14");
    expect(r).toMatchObject({ ok: true, value: { rate: "45.3354", source: "yahoo" } });
    const good = await harness();
    expect(await good.market.fxRate("USD", "UAH", "2026-12-13")).toMatchObject({
      ok: true,
      value: { rate: "45.2412", source: "nbu" },
    });
    good.setNow("2026-12-20T10:00:00Z");
    await good.market.fxRate("USD", "UAH", "2026-12-13");
    expect(good.calls).toHaveLength(1);
    good.setOffline(true);
    const later = await good.market.fxRate("USD", "UAH", "2026-12-20");
    expect(later).toMatchObject({ ok: true, stale: true, value: { date: "2026-12-13" } });
    expect(await good.market.fxRate("UAH", "UAH", "2026-12-20")).toMatchObject({
      ok: true,
      value: { rate: "1" },
    });
    const keys = (await listMarketCache(good.store.db, "fx:")).map((r) => r.key);
    expect(keys).toEqual(["fx:USD:UAH:2026-12-13"]);
  });

  it("crypto rates go through the coin's USD price", async () => {
    const h = await harness();
    const r = await h.market.fxRate("BTC", "UAH", "2026-12-14");
    // 45160 × 45.2412
    expect(r).toMatchObject({ ok: true, value: { rate: "2043092.592", source: "coingecko" } });
  });

  it("ratesFromMarket feeds FinanceCtx.rates and never throws", async () => {
    const h = await harness();
    const rates = ratesFromMarket(h.market);
    expect(await rates("USD", "UAH", "2026-12-14")).toBe("45.2412");
    h.setOffline(true);
    expect(await rates("EUR", "UAH", "2026-12-14")).toBeNull();
  });

  it("cache rows are local only", async () => {
    const h = await harness();
    await h.market.quote("VOO");
    expect(await h.store.db.select().from(schema.syncOutbox).all()).toEqual([]);
  });
});
