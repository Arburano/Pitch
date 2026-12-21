import {
  type Category,
  dayOf,
  daysInMonth,
  groupByDay,
  type Tx,
  type TxListResult,
  txMatches,
} from "@study/finance-module";
import type { OpsFilter, PeriodFilter } from "../app/route";
import { dayShort, monthTitle, type UiLocale } from "./format";

/** Ключ фільтра для операцій без категорії (або з видаленою). */
export const NO_CATEGORY = "none";
const OWN = ":own";
/** Лише власні операції категорії, без підкатегорій. */
export const ownKey = (id: string) => `${id}${OWN}`;

type CatNode = Pick<Category, "id" | "parentId">;

/** Ланцюжок від категорії до верхнього рівня; порожній — без категорії чи невідома. */
function chain(id: string | null, cats: ReadonlyMap<string, CatNode>): string[] {
  const out: string[] = [];
  let cur = id ? cats.get(id) : undefined;
  while (cur && !out.includes(cur.id)) {
    out.push(cur.id);
    cur = cur.parentId ? cats.get(cur.parentId) : undefined;
  }
  return out;
}

export const indexCategories = (cats: readonly CatNode[]) => new Map(cats.map((c) => [c.id, c]));

/** Категорія верхнього рівня — те саме згортання, що й в Аналітиці. */
export const topCategory = (id: string | null, cats: ReadonlyMap<string, CatNode>) =>
  chain(id, cats).at(-1) ?? null;

export function matchesCategory(
  id: string | null,
  key: string,
  cats: ReadonlyMap<string, CatNode>,
): boolean {
  if (key.endsWith(OWN)) return id === key.slice(0, -OWN.length);
  const path = chain(id, cats);
  return key === NO_CATEGORY ? path.length === 0 : path.includes(key);
}

/** Відбір за текстом і категорією з перерахунком сум днів і підсумку. */
export function filterList(
  list: TxListResult,
  cats: readonly CatNode[],
  f: { q?: string; category?: string },
): TxListResult {
  if (!f.q?.trim() && !f.category) return list;
  const index = indexCategories(cats);
  const rows: Tx[] = [];
  for (const d of list.days) {
    for (const tx of d.items) {
      if (f.q && !txMatches(tx, f.q)) continue;
      if (f.category && !matchesCategory(tx.categoryId, f.category, index)) continue;
      rows.push(tx);
    }
  }
  return { baseCurrency: list.baseCurrency, ...groupByDay(rows) };
}

export type Period =
  | { type: "month"; month: string }
  | { type: "range"; from: string; to: string }
  | { type: "all" };

export function periodOf(f: PeriodFilter | undefined, thisMonth: string): Period {
  if (f?.all) return { type: "all" };
  if (f?.from && f.to) return { type: "range", from: f.from, to: f.to };
  return { type: "month", month: f?.month ?? thisMonth };
}

/** Період → вхід команд (`month` | `from`/`to` | нічого). */
export function periodInput(p: Period) {
  if (p.type === "month") return { month: p.month };
  return p.type === "range" ? { from: p.from, to: p.to } : {};
}

/** Фільтр із новим періодом; решта умов лишається. Поточний місяць — типовий, у маршрут не йде. */
export function withPeriod<T extends PeriodFilter>(
  f: T | undefined,
  p: Period,
  thisMonth: string,
): T {
  const { month: _m, from: _f, to: _t, all: _a, ...rest } = (f ?? {}) as PeriodFilter & object;
  const period: PeriodFilter =
    p.type === "all"
      ? { all: true }
      : p.type === "range"
        ? { from: p.from, to: p.to }
        : p.month === thisMonth
          ? {}
          : { month: p.month };
  return { ...rest, ...period } as T;
}

/** Прибрати порожні умови. */
export function cleanFilter(f: OpsFilter): OpsFilter {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as OpsFilter;
}

/** «грудень 2026» / «5 лист – 4 груд 2026» / «увесь час». */
export function periodLabel(p: Period, locale: UiLocale, all: string): string {
  if (p.type === "all") return all;
  if (p.type === "month") return monthTitle(p.month, locale);
  const [fy, ty] = [p.from.slice(0, 4), p.to.slice(0, 4)];
  return `${dayShort(p.from, locale)}${fy === ty ? "" : ` ${fy}`} – ${dayShort(p.to, locale)} ${ty}`;
}

/** Межі місяця датами — початкові значення довільного періоду. */
export const monthBounds = (month: string) => ({
  from: dayOf(month, 1),
  to: dayOf(month, daysInMonth(month)),
});
