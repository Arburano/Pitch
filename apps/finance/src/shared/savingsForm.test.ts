import { describe, expect, it } from "vitest";
import {
  type BuyDraft,
  buyInput,
  buyTotalMinor,
  formatQty,
  invalidBuyFields,
  invalidSellFields,
  parseRatePercent,
  ratePercent,
  sellInput,
  sellPreview,
  signedPercent,
} from "./savingsForm";

describe("savings form helpers", () => {
  it("parses and prints deposit rates in basis points", () => {
    expect(parseRatePercent("13,5")).toBe(1350);
    expect(parseRatePercent("11")).toBe(1100);
    expect(parseRatePercent(" 9.25% ")).toBe(925);
    expect(parseRatePercent("")).toBeNull();
    expect(parseRatePercent("abc")).toBeUndefined();
    expect(ratePercent(1350)).toBe("13,5%");
    expect(ratePercent(1100)).toBe("11%");
    expect(ratePercent(925)).toBe("9,25%");
  });

  it("formats signed changes and quantities", () => {
    expect(signedPercent(120)).toBe("+1,2%");
    expect(signedPercent(-40)).toBe("−0,4%");
    expect(signedPercent(4)).toBe("0,0%");
    expect(formatQty("0.031", "uk")).toBe("0,031");
    expect(formatQty("1500", "en")).toBe("1,500");
  });

  it("validates a purchase and computes its total exactly", () => {
    const d: BuyDraft = {
      accountId: "a",
      asset: "etf",
      symbol: "voo",
      quantity: "1,5",
      price: "637.802",
      currency: "USD",
      payFromAccountId: "",
    };
    expect(invalidBuyFields(d)).toEqual([]);
    expect(buyTotalMinor(d)).toBe(95_670); // 956.703 → 956.70
    expect(buyInput(d)).toEqual({
      accountId: "a",
      symbol: "VOO",
      asset: "etf",
      quantity: "1.5",
      price: "637.802",
      currency: "USD",
    });
    expect(invalidBuyFields({ ...d, symbol: "", quantity: "0", price: "x" })).toEqual([
      "symbol",
      "quantity",
      "price",
    ]);
  });

  it("sell: limits the quantity and previews the gain like the command", () => {
    const p = { quantity: "3", costMinor: 90_000, costCurrency: "USD" };
    const d = {
      quantity: "1,5",
      price: "350.50",
      toAccountId: "",
      toAmount: "",
      date: "2026-12-14",
    };
    expect(sellPreview(d, p)).toEqual({ proceedsMinor: 52_575, gainMinor: 7_575 });
    expect(sellPreview(d, { ...p, costMinor: null })?.gainMinor).toBeNull();
    expect(invalidSellFields({ ...d, quantity: "3.0001" }, "3")).toEqual(["tooMuch"]);
    expect(invalidSellFields({ ...d, quantity: "3.0" }, "3")).toEqual([]);
    expect(invalidSellFields({ ...d, quantity: "", price: "0" }, "3")).toEqual([
      "quantity",
      "price",
    ]);
    expect(sellInput(d, "h1", "2026-12-14", "Sale")).toEqual({
      id: "h1",
      quantity: "1.5",
      price: "350.5",
      title: "Sale",
    });
  });
});
