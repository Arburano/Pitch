import {
  convertMinor,
  FinanceError,
  isRate,
  minorToDecimal,
  normalizeDecimal,
  parseAmount,
  type Tx,
} from "@study/finance-module";

export type TxFormKind = "expense" | "income" | "transfer";

export interface TxDraft {
  kind: TxFormKind;
  /** Як ввів користувач: `125,50`. */
  amount: string;
  accountId: string;
  /** Переказ: на який рахунок. */
  toAccountId: string;
  /** Переказ між валютами (або з комісією): скільки прийшло; порожньо — та сама сума. */
  toAmount: string;
  categoryId: string | null;
  /** YYYY-MM-DD */
  date: string;
  note: string;
  tag: string;
  /** Курс до базової вручну; порожньо — за курсом дня. */
  fxRate: string;
}

/** Сума для поля вводу: 12550 → `125,50`, 300000 → `3000`. */
export function amountText(minor: number, currency: string): string {
  return minorToDecimal(minor, currency).replace(/\.0+$/, "").replace(".", ",");
}

/** Мінімальні одиниці або null, якщо сума порожня, нульова чи не розпізнана. */
export function amountMinor(text: string, currency: string): number | null {
  if (!text.trim()) return null;
  try {
    const v = parseAmount(text, currency);
    return v > 0 ? v : null;
  } catch (e) {
    if (e instanceof FinanceError) return null;
    throw e;
  }
}

/** Курс із поля: «41,5» → "41.5"; порожньо — undefined; не курс — null. */
export function rateValue(text: string): string | null | undefined {
  if (!text.trim()) return undefined;
  try {
    const r = normalizeDecimal(text);
    return isRate(r) ? r : null;
  } catch (e) {
    if (e instanceof FinanceError) return null;
    throw e;
  }
}

/** Сума в базовій валюті за введеним курсом; null — рахувати нема з чого. */
export function baseByRate(
  minor: number | null,
  currency: string,
  base: string,
  rate: string,
): number | null {
  const r = rateValue(rate);
  if (minor === null || !r) return null;
  try {
    return convertMinor(minor, currency, base, r);
  } catch (e) {
    if (e instanceof FinanceError) return null;
    throw e;
  }
}

/** Порожня чернетка. */
export const newTxDraft = (kind: TxFormKind, accountId: string, date: string): TxDraft => ({
  kind,
  amount: "",
  accountId,
  toAccountId: "",
  toAmount: "",
  categoryId: null,
  date,
  note: "",
  tag: "",
  fxRate: "",
});

/** `toCurrency` — валюта рахунку-отримувача (для суми, що прийшла). */
export function draftFromTx(tx: Tx, toCurrency = tx.currency): TxDraft {
  const received = tx.toAmountMinor ?? null;
  const differs = received !== null && (toCurrency !== tx.currency || received !== tx.amountMinor);
  return {
    kind: tx.kind,
    amount: amountText(tx.amountMinor, tx.currency),
    accountId: tx.accountId,
    toAccountId: tx.toAccountId ?? "",
    toAmount: differs ? amountText(received, toCurrency) : "",
    categoryId: tx.categoryId,
    date: tx.localDate,
    note: tx.note ?? "",
    tag: tx.tag ?? "",
    fxRate: "",
  };
}

export type TxField = "amount" | "toAccount" | "toAmount" | "fxRate";

export function invalidTxFields(d: TxDraft, cur: { from: string; to: string | null }): TxField[] {
  const out: TxField[] = [];
  if (amountMinor(d.amount, cur.from) === null) out.push("amount");
  if (rateValue(d.fxRate) === null) out.push("fxRate");
  if (d.kind === "transfer") {
    if (!cur.to || d.toAccountId === d.accountId) out.push("toAccount");
    else if (cur.to !== cur.from || d.toAmount.trim()) {
      if (amountMinor(d.toAmount, cur.to) === null) out.push("toAmount");
    }
  }
  return out;
}

const rateInput = (d: TxDraft) => {
  const r = rateValue(d.fxRate);
  return r ? { fxRate: r } : {};
};

/** Поля переказу; без окремої суми прийшло стільки ж, скільки пішло. */
const transferInput = (d: TxDraft) => ({
  toAccountId: d.toAccountId,
  toAmount: d.toAmount.trim() || d.amount,
});

/** Вхід `finance.tx.add`. Дата сьогодні — момент «зараз» (без явного часу). */
export function addInput(d: TxDraft, today: string) {
  return {
    kind: d.kind,
    amount: d.amount,
    accountId: d.accountId,
    ...(d.kind === "transfer"
      ? transferInput(d)
      : d.categoryId
        ? { categoryId: d.categoryId }
        : {}),
    ...rateInput(d),
    ...(d.date !== today ? { occurredAt: d.date } : {}),
    ...(d.note.trim() ? { note: d.note.trim() } : {}),
    ...(d.tag.trim() ? { tag: d.tag.trim() } : {}),
  };
}

/** Вхід `finance.tx.update`: дата — лише якщо змінилась (інакше час операції лишається). */
export function updateInput(id: string, d: TxDraft, prev: Tx) {
  return {
    id,
    kind: d.kind,
    amount: d.amount,
    accountId: d.accountId,
    ...(d.kind === "transfer" ? transferInput(d) : { categoryId: d.categoryId }),
    ...rateInput(d),
    ...(d.date !== prev.localDate ? { occurredAt: d.date } : {}),
    note: d.note.trim() || null,
    tag: d.tag.trim() || null,
  };
}
