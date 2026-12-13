import { FinanceError, minorToDecimal, parseAmount, type Tx } from "@study/finance-module";

export interface TxDraft {
  kind: "expense" | "income";
  /** Як ввів користувач: `125,50`. */
  amount: string;
  accountId: string;
  categoryId: string | null;
  /** YYYY-MM-DD */
  date: string;
  note: string;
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

export function draftFromTx(tx: Tx): TxDraft {
  return {
    kind: tx.kind === "income" ? "income" : "expense",
    amount: amountText(tx.amountMinor, tx.currency),
    accountId: tx.accountId,
    categoryId: tx.categoryId,
    date: tx.localDate,
    note: tx.note ?? "",
  };
}

/** Вхід `finance.tx.add`. Дата сьогодні — момент «зараз» (без явного часу). */
export function addInput(d: TxDraft, today: string) {
  return {
    kind: d.kind,
    amount: d.amount,
    accountId: d.accountId,
    ...(d.categoryId ? { categoryId: d.categoryId } : {}),
    ...(d.date !== today ? { occurredAt: d.date } : {}),
    ...(d.note.trim() ? { note: d.note.trim() } : {}),
  };
}

/** Вхід `finance.tx.update`: дата — лише якщо змінилась (інакше час операції лишається). */
export function updateInput(id: string, d: TxDraft, prev: Tx) {
  return {
    id,
    kind: d.kind,
    amount: d.amount,
    accountId: d.accountId,
    categoryId: d.categoryId,
    ...(d.date !== prev.localDate ? { occurredAt: d.date } : {}),
    note: d.note.trim() || null,
  };
}
