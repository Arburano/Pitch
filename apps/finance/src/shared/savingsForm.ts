import {
  type HoldingAsset,
  isPositiveDecimal,
  mulToMinor,
  normalizeDecimal,
  type Position,
  parseDec,
  soldCostMinor,
} from "@study/finance-module";
import { MONEY_LOCALE, type UiLocale } from "./format";

/** Ставка «13,5» (% річних) → 1350 bp; порожньо — null; не число — undefined. */
export function parseRatePercent(input: string): number | null | undefined {
  const s = input.trim().replace(",", ".").replace(/%$/, "").trim();
  if (s === "") return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return undefined;
  const [i = "0", f = ""] = s.split(".");
  return Number(i) * 100 + Number(f.padEnd(2, "0"));
}

/** 1350 bp → «13,5%» (до двох знаків, без зайвих нулів). */
export function ratePercent(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(Math.abs(bp % 100))
    .padStart(2, "0")
    .replace(/0+$/, "");
  return `${whole.toLocaleString(MONEY_LOCALE)}${frac ? `,${frac}` : ""}%`;
}

/** Зміна в bp зі знаком і одним знаком після коми: −40 → «−0,4%», 120 → «+1,2%». */
export function signedPercent(bp: number): string {
  const tenths = Math.round(bp / 10);
  const abs = Math.abs(tenths);
  const body = `${Math.floor(abs / 10).toLocaleString(MONEY_LOCALE)},${abs % 10}%`;
  if (abs === 0) return "0,0%";
  return `${tenths < 0 ? "−" : "+"}${body}`;
}

/** Кількість «0.031» → «0,031» (uk) / «0.031» (en); тисячі — з пробілом/комою. */
export function formatQty(quantity: string, locale: UiLocale): string {
  const [i = "0", f] = quantity.split(".");
  const int = BigInt(i).toLocaleString(locale === "en" ? "en-GB" : MONEY_LOCALE);
  return f ? `${int}${locale === "en" ? "." : ","}${f}` : int;
}

/** Ціна за одиницю (десятковий рядок) у валюті: до 2 знаків для ≥ 1, інакше до 6. */
export function formatPrice(price: string, currency: string): string {
  const n = Number(price);
  const digits = n >= 1 ? 2 : 6;
  try {
    return new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: n >= 1 ? 2 : 0,
      maximumFractionDigits: digits,
    }).format(price as unknown as number);
  } catch {
    return `${price} ${currency}`;
  }
}

/** «12 груд, 18:30» / «12 Dec, 18:30» — момент отримання котирувань (час пристрою). */
export function stampWhen(ms: number, locale: UiLocale): string {
  const d = new Date(ms);
  const loc = locale === "en" ? "en-GB" : "uk-UA";
  const day = new Intl.DateTimeFormat(loc, { day: "numeric", month: "short" })
    .format(d)
    .replace(/\.$/, "");
  const time = new Intl.DateTimeFormat(loc, { hour: "2-digit", minute: "2-digit" }).format(d);
  return `${day}, ${time}`;
}

export interface BuyDraft {
  accountId: string;
  asset: HoldingAsset;
  symbol: string;
  quantity: string;
  price: string;
  currency: string;
  /** "" — з вільних коштів рахунку. */
  payFromAccountId: string;
}

export type BuyField = "symbol" | "quantity" | "price";

const decimal = (s: string) => {
  try {
    const v = normalizeDecimal(s);
    return isPositiveDecimal(v) ? v : null;
  } catch {
    return null;
  }
};

export function invalidBuyFields(d: BuyDraft): BuyField[] {
  const out: BuyField[] = [];
  if (!/^[A-Za-z0-9.\-=^]{1,24}$/.test(d.symbol.trim())) out.push("symbol");
  if (!decimal(d.quantity)) out.push("quantity");
  if (!decimal(d.price)) out.push("price");
  return out;
}

/** Чернетка → вхід `finance.holding.buy`. */
export function buyInput(d: BuyDraft) {
  return {
    accountId: d.accountId,
    symbol: d.symbol.trim().toUpperCase(),
    asset: d.asset,
    quantity: decimal(d.quantity),
    price: decimal(d.price),
    currency: d.currency,
    ...(d.payFromAccountId ? { payFromAccountId: d.payFromAccountId } : {}),
  };
}

/** Сума покупки для підказки «Разом» (так само, як рахує команда); null — поки не порахувати. */
export function buyTotalMinor(d: BuyDraft): number | null {
  const q = decimal(d.quantity);
  const p = decimal(d.price);
  if (!q || !p) return null;
  try {
    return mulToMinor([q, p], d.currency);
  } catch {
    return null;
  }
}

/** Валюта ціни за замовчуванням: крипта й цінні папери — USD (котирування Yahoo/CoinGecko). */
export const defaultPriceCurrency = (_asset: HoldingAsset, accountCurrency: string) =>
  accountCurrency === "UAH" ? "USD" : accountCurrency;

export interface SellDraft {
  quantity: string;
  price: string;
  /** "" — лишити вільними коштами рахунку. */
  toAccountId: string;
  /** Порожньо — за курсом дня. */
  toAmount: string;
  date: string;
}

export type SellField = "quantity" | "tooMuch" | "price";

/** a > b для додатних десяткових рядків, точно. */
function moreThan(a: string, b: string): boolean {
  const x = parseDec(a);
  const y = parseDec(b);
  return x.int * 10n ** BigInt(y.scale) > y.int * 10n ** BigInt(x.scale);
}

export function invalidSellFields(d: SellDraft, held: string): SellField[] {
  const out: SellField[] = [];
  const q = decimal(d.quantity);
  if (!q) out.push("quantity");
  else if (moreThan(q, held)) out.push("tooMuch");
  if (!decimal(d.price)) out.push("price");
  return out;
}

/** Виручка й результат продажу у валюті позиції — ті самі формули, що в команді. */
export function sellPreview(
  d: SellDraft,
  p: Pick<Position, "quantity" | "costMinor" | "costCurrency">,
): { proceedsMinor: number; gainMinor: number | null } | null {
  if (invalidSellFields(d, p.quantity).length > 0) return null;
  const q = decimal(d.quantity) as string;
  try {
    const proceedsMinor = mulToMinor([q, decimal(d.price) as string], p.costCurrency);
    return {
      proceedsMinor,
      gainMinor:
        p.costMinor === null ? null : proceedsMinor - soldCostMinor(p.costMinor, q, p.quantity),
    };
  } catch {
    return null;
  }
}

/** Чернетка → вхід `finance.holding.sell`. */
export function sellInput(d: SellDraft, id: string, today: string, title: string) {
  return {
    id,
    quantity: decimal(d.quantity),
    price: decimal(d.price),
    title,
    ...(d.toAccountId ? { toAccountId: d.toAccountId } : {}),
    ...(d.toAccountId && d.toAmount.trim() ? { toAmount: d.toAmount } : {}),
    ...(d.date !== today ? { occurredAt: d.date } : {}),
  };
}
