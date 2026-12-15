import { DATE_RE, daysInMonth, type SubPeriod, type Subscription } from "@study/finance-module";
import { amountMinor, amountText } from "./txForm";

export interface SubDraft {
  title: string;
  /** Як ввів користувач: `9,99`. */
  amount: string;
  currency: string;
  accountId: string;
  categoryId: string | null;
  period: SubPeriod;
  /** Кожні N періодів — текст поля. */
  every: string;
  /** YYYY-MM-DD */
  nextChargeOn: string;
  remindDaysBefore: number;
  active: boolean;
  note: string;
}

export type SubField = "title" | "amount" | "every" | "nextChargeOn";

/** Варіанти «нагадати за N днів» у шторці (0 — у день списання). */
/** -1 — без нагадування (`NO_REMINDER`), 0 — у день списання. */
export const REMIND_OPTIONS = [-1, 0, 1, 2, 3, 7] as const;

/** Валюти, які пропонує шторка (плюс валюта рахунку й підписки, якщо їх тут немає). */
export const SUB_CURRENCIES = ["UAH", "USD", "EUR", "PLN", "GBP"] as const;

export function draftFromSub(s: Subscription): SubDraft {
  return {
    title: s.title,
    amount: amountText(s.amountMinor, s.currency),
    currency: s.currency,
    accountId: s.accountId,
    categoryId: s.categoryId,
    period: s.period,
    every: String(s.every),
    nextChargeOn: s.nextChargeOn,
    remindDaysBefore: s.remindDaysBefore,
    active: s.active,
    note: s.note ?? "",
  };
}

export function newSubDraft(opts: {
  today: string;
  accountId: string;
  currency: string;
  categoryId: string | null;
  /** Типове «Нагадати» з налаштувань (`remindDaysDefault`). */
  remindDaysBefore?: number;
}): SubDraft {
  return {
    title: "",
    amount: "",
    currency: opts.currency,
    accountId: opts.accountId,
    categoryId: opts.categoryId,
    period: "month",
    every: "1",
    nextChargeOn: opts.today,
    remindDaysBefore: opts.remindDaysBefore ?? 1,
    active: true,
    note: "",
  };
}

const everyOf = (text: string): number | null => {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= 1 && n <= 120 ? n : null;
};

const validDate = (s: string) =>
  DATE_RE.test(s) && Number(s.slice(8)) <= daysInMonth(s.slice(0, 7));

/** Поля з помилкою (порожній список — можна зберігати). */
export function invalidSubFields(d: SubDraft): SubField[] {
  const out: SubField[] = [];
  if (!d.title.trim()) out.push("title");
  if (amountMinor(d.amount, d.currency) === null) out.push("amount");
  if (everyOf(d.every) === null) out.push("every");
  if (!validDate(d.nextChargeOn)) out.push("nextChargeOn");
  return out;
}

/** Вхід `finance.sub.add` (або `update` з `id`). Сума — у мінімальних одиницях валюти підписки. */
export function subInput(d: SubDraft, id?: string) {
  const fields = {
    title: d.title.trim(),
    amountMinor: amountMinor(d.amount, d.currency) ?? 0,
    currency: d.currency,
    accountId: d.accountId,
    period: d.period,
    every: everyOf(d.every) ?? 1,
    nextChargeOn: d.nextChargeOn,
    remindDaysBefore: d.remindDaysBefore,
    active: d.active,
  };
  if (id) {
    return { id, ...fields, categoryId: d.categoryId, note: d.note.trim() || null };
  }
  return {
    ...fields,
    ...(d.categoryId ? { categoryId: d.categoryId } : {}),
    ...(d.note.trim() ? { note: d.note.trim() } : {}),
  };
}

/** Сітка календаря місяця з понеділка: null — порожні клітинки перед 1-м числом. */
export function monthGrid(month: string): (string | null)[] {
  const first = new Date(`${month}-01T12:00:00Z`).getUTCDay();
  const lead = (first + 6) % 7;
  const out: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= daysInMonth(month); d++) out.push(`${month}-${String(d).padStart(2, "0")}`);
  return out;
}
