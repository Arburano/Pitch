import { describe, expect, it } from "vitest";
import { localDateOf, prevMonth } from "./dates";
import {
  convertMinor,
  divRoundHalfEven,
  exponentOf,
  formatMoney,
  minorToDecimal,
  parseAmount,
} from "./money";
import { uuidv5 } from "./uuid";

const norm = (s: string) => s.replace(/[  ]/g, " ");

describe("exponents", () => {
  it("uses ISO 4217 and 8 for crypto", () => {
    expect(exponentOf("UAH")).toBe(2);
    expect(exponentOf("JPY")).toBe(0);
    expect(exponentOf("BTC")).toBe(8);
    expect(exponentOf("USDT")).toBe(8);
    expect(exponentOf("KWD")).toBe(3);
    expect(() => exponentOf("usd")).toThrow(/Unknown currency/);
    expect(() => exponentOf("DOGE")).toThrow(/Unknown currency/);
  });
});

describe("parseAmount", () => {
  it.each([
    ["1 234,56", "UAH", 123456],
    ["1234.56", "UAH", 123456],
    ["1,234.56", "USD", 123456],
    ["1.234,56", "EUR", 123456],
    ["1 234", "UAH", 123400],
    ["1 234,5", "UAH", 123450],
    ["1'234", "CHF", 123400],
    ["1.234.567", "UAH", 123456700],
    ["0,05", "UAH", 5],
    [",5", "UAH", 50],
    ["125", "JPY", 125],
    ["₴ 125,50", "UAH", 12550],
    ["125.50 UAH", "UAH", 12550],
    ["-12,30", "UAH", -1230],
    ["+7", "UAH", 700],
    ["0.00000001", "BTC", 1],
    ["0.1", "ETH", 10000000],
    ["-₴125", "UAH", -12500],
    ["₴-125", "UAH", -12500],
    ["- ₴ 1 250,5", "UAH", -125050],
    ["+$7.25", "USD", 725],
  ])("%s %s → %d", (input, cur, minor) => {
    expect(parseAmount(input, cur)).toBe(minor);
  });

  it("never uses floats (0.1 + 0.2 style values stay exact)", () => {
    expect(parseAmount("0.29", "USD")).toBe(29);
    expect(parseAmount("1.15", "USD")).toBe(115);
    expect(parseAmount("90071992547409.91", "USD")).toBe(9007199254740991);
  });

  it.each([
    ["", "UAH"],
    ["abc", "UAH"],
    ["1,2,3", "UAH"],
    ["12,34,567", "UAH"],
    ["1.234,5.6", "UAH"],
    ["1,234", "UAH"], // one separator is decimal: 3 decimals > 2 for UAH
    ["1.5", "JPY"],
    ["0.000000001", "BTC"],
    ["90071992547409.92", "USD"],
    ["--5", "UAH"],
    ["-+5", "UAH"],
    ["5-", "UAH"],
    ["12#5", "UAH"],
    ["₴", "UAH"],
  ])("rejects %s %s", (input, cur) => {
    expect(() => parseAmount(input, cur)).toThrow();
  });
});

describe("format", () => {
  it("renders decimals exactly", () => {
    expect(minorToDecimal(123456, "UAH")).toBe("1234.56");
    expect(minorToDecimal(-5, "UAH")).toBe("-0.05");
    expect(minorToDecimal(125, "JPY")).toBe("125");
    expect(minorToDecimal(1, "BTC")).toBe("0.00000001");
  });

  it("formats with Intl in uk-UA by default", () => {
    const uah = norm(formatMoney(123456, "UAH"));
    expect(uah).toContain("1 234,56");
    expect(uah).toMatch(/₴|грн/);
    expect(
      norm(formatMoney(364000, "UAH", { signDisplay: "always", trimZeroFraction: true })),
    ).toMatch(/^\+.*3 640(?!,)/);
    expect(norm(formatMoney(123456, "USD", { locale: "en-US" }))).toBe("$1,234.56");
    expect(norm(formatMoney(1, "USDT", { locale: "en-US" }))).toBe("0.00000001 USDT");
    expect(norm(formatMoney(9007199254740991, "USD", { locale: "en-US" }))).toBe(
      "$90,071,992,547,409.91",
    );
  });
});

describe("conversion", () => {
  it("rounds half to even", () => {
    expect(divRoundHalfEven(25n, 10n)).toBe(2n);
    expect(divRoundHalfEven(35n, 10n)).toBe(4n);
    expect(divRoundHalfEven(26n, 10n)).toBe(3n);
    expect(divRoundHalfEven(-25n, 10n)).toBe(-2n);
    expect(divRoundHalfEven(-35n, 10n)).toBe(-4n);
    expect(divRoundHalfEven(24n, 10n)).toBe(2n);
  });

  it("converts with a decimal-string rate", () => {
    expect(convertMinor(1000, "USD", "UAH", "41.25")).toBe(41250);
    expect(convertMinor(1, "USD", "UAH", "0.5")).toBe(0); // 0.5 → even 0
    expect(convertMinor(3, "USD", "UAH", "0.5")).toBe(2); // 1.5 → 2
    expect(convertMinor(1000, "JPY", "UAH", "0.2712")).toBe(27120);
    expect(convertMinor(100000, "UAH", "JPY", "3.6873")).toBe(3687);
    expect(convertMinor(1_000_000, "BTC", "UAH", "4000000")).toBe(4_000_000);
    expect(convertMinor(500, "UAH", "UAH", "1")).toBe(500);
    expect(() => convertMinor(1, "USD", "UAH", "0")).toThrow(/Bad exchange rate/);
    expect(() => convertMinor(1, "USD", "UAH", "1e3")).toThrow(/Bad exchange rate/);
  });
});

describe("dates", () => {
  it("computes the local date in the given time zone", () => {
    const ms = Date.parse("2026-12-12T22:30:00Z");
    expect(localDateOf(ms, "UTC")).toBe("2026-12-12");
    expect(localDateOf(ms, "Europe/Kyiv")).toBe("2026-12-13");
    expect(localDateOf(ms, "America/New_York")).toBe("2026-12-12");
    expect(prevMonth("2026-01")).toBe("2025-12");
  });
});

describe("uuidv5", () => {
  it("matches the RFC 9562 test vector", async () => {
    const dns = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
    expect(await uuidv5("www.example.com", dns)).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
    expect(await uuidv5("fin:acc:default")).toBe(await uuidv5("fin:acc:default"));
    expect(await uuidv5("fin:acc:default")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab]/);
  });
});
