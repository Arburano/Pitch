import { FinanceError } from "./errors";
import { divRoundHalfEven, exponentOf } from "./money";

/**
 * Точна десяткова арифметика для кількостей, цін і курсів (рядки на кшталт "0.0310", "637.802").
 * Правило: множимо всі множники точно (BigInt), а округлюємо **один раз** — у кінці, до мінімальних
 * одиниць валюти результату, банківським округленням (половина — до парного).
 */
export interface Dec {
  /** Ціле без коми: "12.50" → 1250n. */
  int: bigint;
  /** Кількість знаків після коми: "12.50" → 2. */
  scale: number;
}

const DEC_RE = /^-?\d+(\.\d+)?$/;

export const isDecimal = (s: string) => DEC_RE.test(s);

/** Додатне десяткове число (кількість, ціна): "1.5", "0.031". */
export const isPositiveDecimal = (s: string) =>
  DEC_RE.test(s) && !s.startsWith("-") && /[1-9]/.test(s);

export function parseDec(s: string): Dec {
  if (!DEC_RE.test(s)) throw new FinanceError("invalid", `Not a decimal number: "${s}"`);
  const neg = s.startsWith("-");
  const [i = "0", f = ""] = (neg ? s.slice(1) : s).split(".");
  const int = BigInt(i + f);
  return { int: neg ? -int : int, scale: f.length };
}

/** Десятковий рядок без зайвих нулів: (1250n, 2) → "12.5". */
export function decToString(d: Dec): string {
  const neg = d.int < 0n;
  const digits = (neg ? -d.int : d.int).toString().padStart(d.scale + 1, "0");
  let out = d.scale ? `${digits.slice(0, -d.scale)}.${digits.slice(-d.scale)}` : digits;
  if (out.includes(".")) out = out.replace(/0+$/, "").replace(/\.$/, "");
  return neg && out !== "0" ? `-${out}` : out;
}

/** Нормалізує рядок користувача: "1,5" → "1.5", "0010" → "10". */
export function normalizeDecimal(input: string): string {
  const s = input
    .trim()
    .replace(/[\s  ]/g, "")
    .replace(",", ".");
  return decToString(parseDec(s));
}

export function mulDec(...factors: Dec[]): Dec {
  return factors.reduce((a, b) => ({ int: a.int * b.int, scale: a.scale + b.scale }), {
    int: 1n,
    scale: 0,
  });
}

/** Добуток десяткових рядків у мінімальних одиницях `currency` — одне банківське округлення. */
export function mulToMinor(factors: readonly string[], currency: string): number {
  const p = mulDec(...factors.map(parseDec));
  const exp = exponentOf(currency);
  const v =
    p.scale >= exp
      ? divRoundHalfEven(p.int, 10n ** BigInt(p.scale - exp))
      : p.int * 10n ** BigInt(exp - p.scale);
  if (v > BigInt(Number.MAX_SAFE_INTEGER) || v < -BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new FinanceError("invalid", "Amount is too large");
  }
  return Number(v);
}

/** a / b з `scale` знаками (банківське округлення), без зайвих нулів. b ≠ 0. */
export function divDec(a: string, b: string, scale = 10): string {
  const x = parseDec(a);
  const y = parseDec(b);
  if (y.int === 0n) throw new FinanceError("invalid", "Division by zero");
  // a/b = (x.int / 10^xs) / (y.int / 10^ys) = x.int · 10^(ys + scale - xs) / y.int / 10^scale
  const shift = y.scale + scale - x.scale;
  let num = x.int;
  let den = y.int;
  if (shift >= 0) num *= 10n ** BigInt(shift);
  else den *= 10n ** BigInt(-shift);
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  return decToString({ int: divRoundHalfEven(num, den), scale });
}

/** Зміна `now` відносно `prev` у базисних пунктах (1 bp = 0,01%), банківське округлення. */
export function changeBp(now: string, prev: string): number | null {
  const p = parseDec(prev);
  if (p.int === 0n) return null;
  const n = parseDec(now);
  // (n − p) / p · 10000, привівши до спільного масштабу.
  const s = Math.max(n.scale, p.scale);
  const ni = n.int * 10n ** BigInt(s - n.scale);
  const pi = p.int * 10n ** BigInt(s - p.scale);
  const den = pi < 0n ? -pi : pi;
  return Number(divRoundHalfEven((ni - pi) * 10_000n * (pi < 0n ? -1n : 1n), den));
}

/**
 * Число з JSON провайдера → десятковий рядок (не більше `maxScale` знаків), або null, якщо це
 * не скінченне додатне число. `toFixed` прибирає експоненту (1e-7) і хвіст float (512.340026…).
 */
export function numberToDecimal(n: unknown, maxScale = 8): string | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  const s = decToString(parseDec(n.toFixed(maxScale)));
  return s === "0" ? null : s;
}
