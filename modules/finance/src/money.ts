import { FinanceError } from "./errors";

/**
 * Гроші — ціле число мінімальних одиниць (`*_minor`) + код валюти. Жодних float:
 * розбір рядка, конвертація за курсом і округлення — на BigInt.
 *
 * Експоненти (кількість знаків після коми): ISO 4217 для фіатних валют; для крипти —
 * 8 (як у PLAN.md: «крипта — експонента 8»), зокрема й для USDT, щоб усі криптоактиви
 * мали однакову точність. Інші коди з трьох літер — експонента з `Intl` (ISO 4217).
 */
export const CURRENCY_EXPONENTS: Readonly<Record<string, number>> = {
  UAH: 2,
  USD: 2,
  EUR: 2,
  PLN: 2,
  GBP: 2,
  CHF: 2,
  JPY: 0,
  BTC: 8,
  ETH: 8,
  USDT: 8,
};

const CRYPTO = new Set(["BTC", "ETH", "USDT"]);

export const isCrypto = (currency: string) => CRYPTO.has(currency);

export function exponentOf(currency: string): number {
  const known = CURRENCY_EXPONENTS[currency];
  if (known !== undefined) return known;
  if (/^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits as number;
    } catch {
      // fall through
    }
  }
  throw new FinanceError("invalid", `Unknown currency ${currency}`);
}

export function isCurrency(currency: string): boolean {
  try {
    exponentOf(currency);
    return true;
  } catch {
    return false;
  }
}

const MAX = BigInt(Number.MAX_SAFE_INTEGER);

function toSafe(v: bigint): number {
  if (v > MAX || v < -MAX) throw new FinanceError("invalid", "Amount is too large");
  return Number(v);
}

const pow10 = (n: number) => 10n ** BigInt(n);

/**
 * Рядок користувача → мінімальні одиниці. Розуміє `1 234,56`, `1234.56`, `1,234.56`,
 * `1.234,56`, `1'234`, знак `+`/`-` і символ/код валюти по краях (`₴ 125`, `125 UAH`).
 * Один роздільник, що трапляється один раз, — десятковий (`1,234` → 1.234, тож для UAH
 * це помилка «забагато знаків», а не тихе вгадування тисяч).
 */
export function parseAmount(input: string, currency: string): number {
  const exp = exponentOf(currency);
  const bad = () => new FinanceError("invalid", `Not an amount: "${input}"`);
  const compact = input.trim().replace(/[\s\u00a0\u202f'’_]/g, "");
  // Префікс: символ/код валюти і не більше одного знака в будь-якому порядку (`-₴`, `₴-`).
  const m = /^([^\d.,]*)([\d.,]+)([^\d.,]*)$/u.exec(compact);
  if (!m) throw bad();
  const [, prefix = "", body = "", suffix = ""] = m;
  const signs = prefix.replace(/[^+-]/g, "");
  if (signs.length > 1) throw bad();
  if (!/^[\p{L}\p{Sc}]*$/u.test(prefix.replace(/[+-]/, "")) || !/^[\p{L}\p{Sc}]*$/u.test(suffix)) {
    throw bad();
  }
  const negative = signs === "-";
  const s = body;
  if (!/\d/.test(s)) throw bad();

  const commas = s.split(",").length - 1;
  const dots = s.split(".").length - 1;
  let intPart = s;
  let frac = "";
  let group: string | null = null;
  if (commas && dots) {
    const dec = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
    group = dec === "," ? "." : ",";
    if ((dec === "," ? commas : dots) !== 1) throw bad();
    const at = s.lastIndexOf(dec);
    intPart = s.slice(0, at);
    frac = s.slice(at + 1);
    if (frac.includes(group)) throw bad();
  } else if (commas + dots > 1) {
    group = commas ? "," : ".";
  } else if (commas + dots === 1) {
    const at = s.search(/[.,]/);
    intPart = s.slice(0, at);
    frac = s.slice(at + 1);
  }
  if (group) {
    const g = group === "." ? "\\." : ",";
    if (!new RegExp(`^\\d{1,3}(${g}\\d{3})*$`).test(intPart)) throw bad();
    intPart = intPart.split(group).join("");
  }
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(frac)) throw bad();
  if (frac.length > exp) {
    throw new FinanceError("invalid", `Too many decimals in "${input}": ${currency} has ${exp}`);
  }
  const minor = BigInt((intPart || "0") + frac.padEnd(exp, "0"));
  return toSafe(negative ? -minor : minor);
}

/** Мінімальні одиниці → десятковий рядок без float: (-123456, 2) → "-1234.56". */
export function minorToDecimal(minor: number, currency: string): string {
  const exp = exponentOf(currency);
  const neg = minor < 0;
  const digits = BigInt(Math.abs(minor))
    .toString()
    .padStart(exp + 1, "0");
  const body = exp ? `${digits.slice(0, -exp)}.${digits.slice(-exp)}` : digits;
  return neg ? `-${body}` : body;
}

export interface FormatOptions {
  locale?: string;
  /** `always` — для змін і різниць (`+₴ 3 640`). */
  signDisplay?: "auto" | "always" | "exceptZero" | "never";
  /** Прибрати нульову дробову частину (`₴ 3 640` замість `₴ 3 640,00`). */
  trimZeroFraction?: boolean;
}

/** Форматування через Intl.NumberFormat (типово uk-UA). Значення передається рядком — точно. */
export function formatMoney(minor: number, currency: string, opts: FormatOptions = {}): string {
  const exp = exponentOf(currency);
  const locale = opts.locale ?? "uk-UA";
  const whole = minor % 10 ** exp === 0;
  const digits = opts.trimZeroFraction && whole ? 0 : exp;
  const base: Intl.NumberFormatOptions = {
    minimumFractionDigits: digits,
    maximumFractionDigits: exp,
    signDisplay: opts.signDisplay ?? "auto",
  };
  const value = minorToDecimal(minor, currency) as unknown as number;
  try {
    return new Intl.NumberFormat(locale, {
      ...base,
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    }).format(value);
  } catch {
    // Не ISO-код (USDT): число + код.
    return `${new Intl.NumberFormat(locale, base).format(value)} ${currency}`;
  }
}

/** Ділення з банківським округленням (половина — до парного). d > 0. */
export function divRoundHalfEven(n: bigint, d: bigint): bigint {
  const neg = n < 0n;
  const a = neg ? -n : n;
  let q = a / d;
  const twice = (a % d) * 2n;
  if (twice > d || (twice === d && q % 2n === 1n)) q += 1n;
  return neg ? -q : q;
}

const RATE_RE = /^\d+(\.\d+)?$/;

/** Курс — десятковий рядок > 0: скільки одиниць `to` за одну одиницю `from`. */
export function isRate(rate: string): boolean {
  return RATE_RE.test(rate) && /[1-9]/.test(rate);
}

/** Сума в `from` → сума в `to` за курсом-рядком (BigInt, банківське округлення). */
export function convertMinor(amountMinor: number, from: string, to: string, rate: string): number {
  if (!isRate(rate)) throw new FinanceError("invalid", `Bad exchange rate "${rate}"`);
  const [i = "0", f = ""] = rate.split(".");
  const rateInt = BigInt(i + f);
  const num = BigInt(amountMinor) * rateInt * pow10(exponentOf(to));
  const den = pow10(exponentOf(from) + f.length);
  return toSafe(divRoundHalfEven(num, den));
}
