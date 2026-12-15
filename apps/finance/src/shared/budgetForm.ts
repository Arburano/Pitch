import type { Budget } from "@study/finance-module";
import { amountMinor, amountText } from "./txForm";

/** Ключ поля: id категорії або «total» — ліміт усього місяця. */
export const TOTAL_FIELD = "total";

export type BudgetDraft = Record<string, string>;

export type BudgetOp =
  | { op: "set"; categoryId: string | null; limitMinor: number }
  | { op: "delete"; categoryId: string | null };

const fieldOf = (categoryId: string | null) => categoryId ?? TOTAL_FIELD;

/** Поля форми з чинних лімітів: `{ total: "51000", <id>: "4000" }`. */
export function draftFromBudgets(items: readonly Budget[], currency: string): BudgetDraft {
  const out: BudgetDraft = {};
  for (const b of items) out[fieldOf(b.categoryId)] = amountText(b.limitMinor, currency);
  return out;
}

/** Невалідні поля (не порожні й не сума > 0). */
export function invalidFields(draft: BudgetDraft, currency: string): string[] {
  return Object.entries(draft)
    .filter(([, v]) => v.trim() !== "" && amountMinor(v, currency) === null)
    .map(([k]) => k);
}

/**
 * Що записати: змінені поля → `budget.set`, очищені → `budget.delete`.
 * Успадковані ліміти рахуються чинними: перша зміна копіює їх у місяць (на боці команди).
 */
export function budgetOps(
  items: readonly Budget[],
  draft: BudgetDraft,
  currency: string,
): BudgetOp[] {
  const current = new Map(items.map((b) => [fieldOf(b.categoryId), b.limitMinor]));
  const keys = new Set([...current.keys(), ...Object.keys(draft)]);
  const sets: BudgetOp[] = [];
  const deletes: BudgetOp[] = [];
  for (const k of [...keys].sort()) {
    const categoryId = k === TOTAL_FIELD ? null : k;
    const text = draft[k] ?? "";
    const next = text.trim() === "" ? null : amountMinor(text, currency);
    const was = current.get(k) ?? null;
    if (next === was) continue;
    if (next === null) {
      if (text.trim() === "" && was !== null) deletes.push({ op: "delete", categoryId });
    } else sets.push({ op: "set", categoryId, limitMinor: next });
  }
  return [...sets, ...deletes];
}
