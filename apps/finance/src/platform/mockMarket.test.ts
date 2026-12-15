import { coingeckoProvider, nbuProvider, yahooProvider } from "@study/finance-module";
import { describe, expect, it } from "vitest";
import { demoSeries, mockMarketHttp } from "./mockMarket";

const NOW = Date.parse("2026-12-15T10:00:00Z");
const http = mockMarketHttp({ latencyMs: 0, now: () => NOW });

describe("demo market fixtures", () => {
  it("parse through the real providers", async () => {
    expect(await nbuProvider(http).fxRate("USD", "UAH", "2026-12-15")).toMatchObject({
      rate: "41.5",
      asOf: "2026-12-15",
    });
    const q = await yahooProvider(http).quote("VOO", "security");
    expect(q).toMatchObject({ currency: "USD", price: "520", name: "Vanguard S&P 500 ETF" });
    const h = await yahooProvider(http).history("AAPL", "6m", "security");
    expect(h.points.length).toBeGreaterThan(100);
    expect(h.points.at(-1)?.date).toBe("2026-12-15");
    expect(await coingeckoProvider(http).quote("BTC", "crypto")).toMatchObject({ price: "45160" });
    await expect(yahooProvider(http).quote("NOPE", "security")).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("is deterministic", () => {
    expect(demoSeries("VOO", 30, NOW)).toEqual(demoSeries("VOO", 30, NOW));
    expect(demoSeries("NOPE", 30, NOW)).toEqual([]);
  });
});
