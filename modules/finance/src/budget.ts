import { defineCommand } from "@study/commands";
import { z } from "zod";
import { bucketTotals, type CategoryRef, categoryIndex, shareBp, todayOf } from "./analytics";
import { type Budget, type FinanceCtx, readSettings, repos, requireCategory } from "./context";
import { addMonths, dayOf, daysInMonth, MONTH_RE, monthRange } from "./dates";
import { FinanceError } from "./errors";
import { divRoundHalfEven, parseAmount } from "./money";

/** Ключ ліміту в межах місяця: id категорії або «*» — ліміт на весь місяць. */
const TOTAL = "*";
const keyOf = (categoryId: string | null) => categoryId ?? TOTAL;
/** Ключ витрат за категорією; операції без категорії — окремий ключ, не «*». */
const NONE = "~none";
const spendKey = (categoryId: string | null) => categoryId ?? NONE;

/**
 * Живі бюджети, по одному на (місяць, категорія): дублікати з різних пристроїв
 * зливаються на читанні — перемагає найновіший rev (LWW, як `fin_setting`).
 */
async function latestBudgets(ctx: FinanceCtx): Promise<Map<string, Map<string, Budget>>> {
  const out = new Map<string, Map<string, Budget>>();
  for (const r of await repos(ctx).budgets.list()) {
    let m = out.get(r.month);
    if (!m) {
      m = new Map();
      out.set(r.month, m);
    }
    const k = keyOf(r.categoryId);
    const cur = m.get(k);
    if (!cur || r.rev > cur.rev) m.set(k, r);
  }
  return out;
}

/** Дублікати того самого ключа (усі живі рядки), щоб видалення не «воскрешало» старіший. */
async function rowsOf(ctx: FinanceCtx, month: string, categoryId: string | null) {
  return (await repos(ctx).budgets.list()).filter(
    (r) => r.month === month && keyOf(r.categoryId) === keyOf(categoryId),
  );
}

export interface ResolvedBudgets {
  /** Місяць, чиї ліміти діють: сам `month` або останній раніший із лімітами; null — немає. */
  source: string | null;
  rows: Map<string, Budget>;
}

/**
 * Ліміти місяця: власні рядки, а якщо їх немає — набір останнього попереднього місяця
 * (бюджет «переходить» на наступні місяці, поки його не змінять).
 */
export function resolveBudgets(
  all: Map<string, Map<string, Budget>>,
  month: string,
): ResolvedBudgets {
  const own = all.get(month);
  if (own && own.size > 0) return { source: month, rows: own };
  let best: string | null = null;
  for (const [m, rows] of all) if (m < month && rows.size > 0 && (!best || m > best)) best = m;
  return { source: best, rows: best ? (all.get(best) as Map<string, Budget>) : new Map() };
}

/** Перша зміна місяця, що успадковує ліміти, спершу копіює успадковані в цей місяць. */
async function materialize(ctx: FinanceCtx, month: string) {
  const all = await latestBudgets(ctx);
  const { source, rows } = resolveBudgets(all, month);
  if (!source || source === month) return;
  for (const r of rows.values()) {
    await repos(ctx).budgets.insert({ month, categoryId: r.categoryId, limitMinor: r.limitMinor });
  }
}

async function checkBudgetCategory(ctx: FinanceCtx, categoryId: string) {
  const c = await requireCategory(ctx, categoryId);
  if (c.kind !== "expense")
    throw new FinanceError("invalid", `${c.name} is not an expense category`);
  if (c.parentId) {
    throw new FinanceError("invalid", `Budgets are set on top-level categories, not ${c.name}`);
  }
}

const monthInput = z.string().regex(MONTH_RE, "YYYY-MM");

export const budgetSet = defineCommand({
  id: "finance.budget.set",
  summary: "Set the monthly limit for a category or the whole month (base currency)",
  input: z.object({
    month: monthInput.optional().describe("defaults to this month"),
    categoryId: z
      .string()
      .nullable()
      .optional()
      .describe("top-level expense category; none = total"),
    limit: z.union([z.string(), z.number()]).optional().describe("e.g. '10 000'"),
    limitMinor: z.number().int().optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Budget> => {
    const month = input.month ?? todayOf(ctx).slice(0, 7);
    const categoryId = input.categoryId ?? null;
    if (categoryId) await checkBudgetCategory(ctx, categoryId);
    const { baseCurrency } = await readSettings(ctx);
    const limitMinor =
      input.limitMinor ??
      (input.limit === undefined ? undefined : parseAmount(String(input.limit), baseCurrency));
    if (limitMinor === undefined) throw new FinanceError("invalid", "limit is required");
    if (limitMinor <= 0) throw new FinanceError("invalid", "limit must be positive");
    await materialize(ctx, month);
    const existing = (await latestBudgets(ctx)).get(month)?.get(keyOf(categoryId));
    const { budgets } = repos(ctx);
    if (existing) return (await budgets.update(existing.id, { limitMinor })) as Budget;
    return budgets.insert({ month, categoryId, limitMinor });
  },
});

export const budgetDelete = defineCommand({
  id: "finance.budget.delete",
  summary: "Remove the limit of a category (or the total) for a month",
  input: z.object({
    month: monthInput.optional().describe("defaults to this month"),
    categoryId: z.string().nullable().optional().describe("none = the total limit"),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx) => {
    const month = input.month ?? todayOf(ctx).slice(0, 7);
    const categoryId = input.categoryId ?? null;
    await materialize(ctx, month);
    const rows = await rowsOf(ctx, month, categoryId);
    for (const r of rows) await repos(ctx).budgets.remove(r.id);
    return { month, categoryId, deleted: rows.length > 0 };
  },
});

export interface BudgetListResult {
  /** null — усі місяці. */
  month: string | null;
  /** Місяць, з якого успадковані ліміти (для `month`), або null. */
  inheritedFrom: string | null;
  items: Budget[];
}

export const budgetList = defineCommand({
  id: "finance.budget.list",
  summary: "List limits in effect for a month (inherited from the last month that has them) or all",
  input: z.object({ month: monthInput.optional() }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<BudgetListResult> => {
    const all = await latestBudgets(ctx);
    if (!input.month) {
      const items = [...all.values()]
        .flatMap((m) => [...m.values()])
        .sort(
          (a, b) =>
            b.month.localeCompare(a.month) ||
            keyOf(a.categoryId).localeCompare(keyOf(b.categoryId)),
        );
      return { month: null, inheritedFrom: null, items };
    }
    const { source, rows } = resolveBudgets(all, input.month);
    return {
      month: input.month,
      inheritedFrom: source && source !== input.month ? source : null,
      items: [...rows.values()],
    };
  },
});

// ── Бюджет місяця ────────────────────────────────────────────────────────

export interface BudgetCategory extends CategoryRef {
  limitMinor: number | null;
  spentMinor: number;
  count: number;
  /** limit − spent (від'ємне — перевищено); null без ліміту. */
  leftMinor: number | null;
  /** Витрачено від ліміту, bp; null без ліміту. */
  spentBp: number | null;
  over: boolean;
}

export interface BudgetMonth {
  month: string;
  baseCurrency: string;
  inheritedFrom: string | null;
  /** Ліміт місяця: явний загальний або сума лімітів категорій; null — бюджет не задано. */
  limitMinor: number | null;
  /** Загальний ліміт заданий явно (а не сума категорій). */
  totalExplicit: boolean;
  spentMinor: number;
  count: number;
  leftMinor: number | null;
  spentBp: number | null;
  over: boolean;
  daysInMonth: number;
  /** Днів до кінця, разом із сьогоднішнім (0 — місяць минув). */
  daysLeft: number;
  /** Скільки можна витрачати на день до кінця (вниз до цілого); null — ліміту немає. */
  perDayMinor: number | null;
  /** Позиція маркера «Сьогодні» на смузі місяця, bp (кінець сьогоднішнього дня). */
  todayBp: number;
  /** Витрачено більше, ніж пройшло місяця. */
  aheadOfPace: boolean;
  categories: BudgetCategory[];
}

export const budgetMonth = defineCommand({
  id: "finance.budget.month",
  summary: "Month budget: limit, spent, left, daily allowance, pace and per-category limits",
  input: z.object({ month: monthInput.optional().describe("defaults to this month") }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<BudgetMonth> => {
    const today = todayOf(ctx);
    const thisMonth = today.slice(0, 7);
    const month = input.month ?? thisMonth;
    const days = daysInMonth(month);
    const { baseCurrency } = await readSettings(ctx);
    const { source, rows } = resolveBudgets(await latestBudgets(ctx), month);
    const idx = await categoryIndex(ctx);
    const spent = await bucketTotals(ctx, "expense", dayOf(month, 1), dayOf(month, days), "month");

    const per = new Map<string, { id: string | null; spent: number; n: number }>();
    for (const r of spent) {
      const top = idx.top(r.categoryId);
      const k = spendKey(top);
      const cur = per.get(k) ?? { id: top, spent: 0, n: 0 };
      cur.spent += r.sumMinor;
      cur.n += r.count;
      per.set(k, cur);
    }
    for (const [k, b] of rows) {
      if (k !== TOTAL && !per.has(k)) per.set(k, { id: b.categoryId, spent: 0, n: 0 });
    }
    const categories: BudgetCategory[] = [...per.entries()]
      .map(([k, c]) => {
        const limit = c.id ? (rows.get(k)?.limitMinor ?? null) : null;
        return {
          ...idx.ref(c.id),
          limitMinor: limit,
          spentMinor: c.spent,
          count: c.n,
          leftMinor: limit === null ? null : limit - c.spent,
          spentBp: limit === null ? null : shareBp(c.spent, limit),
          over: limit !== null && c.spent > limit,
        };
      })
      .sort(
        (a, b) =>
          b.spentMinor - a.spentMinor ||
          (b.limitMinor ?? 0) - (a.limitMinor ?? 0) ||
          spendKey(a.categoryId).localeCompare(spendKey(b.categoryId)),
      );

    const total = rows.get(TOTAL)?.limitMinor ?? null;
    const catSum = [...rows.entries()]
      .filter(([k]) => k !== TOTAL)
      .reduce((a, [, b]) => a + b.limitMinor, 0);
    const limit = total ?? (catSum > 0 ? catSum : null);
    const spentMinor = categories.reduce((a, c) => a + c.spentMinor, 0);
    const count = categories.reduce((a, c) => a + c.count, 0);
    const todayDay = Number(today.slice(8));
    const daysLeft = month === thisMonth ? days - todayDay + 1 : month < thisMonth ? 0 : days;
    const elapsed = month === thisMonth ? todayDay : month < thisMonth ? days : 0;
    const todayBp = shareBp(elapsed, days);
    const left = limit === null ? null : limit - spentMinor;
    const spentBp = limit === null ? null : shareBp(spentMinor, limit);
    return {
      month,
      baseCurrency,
      inheritedFrom: source && source !== month ? source : null,
      limitMinor: limit,
      totalExplicit: total !== null,
      spentMinor,
      count,
      leftMinor: left,
      spentBp,
      over: left !== null && left < 0,
      daysInMonth: days,
      daysLeft,
      perDayMinor:
        left === null
          ? null
          : left > 0 && daysLeft > 0
            ? Number(BigInt(left) / BigInt(daysLeft))
            : 0,
      todayBp,
      aheadOfPace: spentBp !== null && month === thisMonth && spentBp > todayBp,
      categories,
    };
  },
});

// ── Історія бюджетів ─────────────────────────────────────────────────────

export interface BudgetHistoryMonth {
  month: string;
  /** Місяць уже закінчився. */
  complete: boolean;
  limitMinor: number | null;
  spentMinor: number;
  pctBp: number | null;
  over: boolean;
  /** Топ-категорії (`top`): витрачено, ліміт і % ліміту. */
  categories: {
    categoryId: string | null;
    spentMinor: number;
    limitMinor: number | null;
    pctBp: number | null;
  }[];
}

export interface BudgetHistory {
  baseCurrency: string;
  months: BudgetHistoryMonth[];
  top: CategoryRef[];
  /** Середні витрати на місяць за завершені місяці діапазону (або за всі, якщо таких немає). */
  averageSpentMinor: number;
  /** Ліміт останнього місяця діапазону. */
  limitMinor: number | null;
}

export const budgetHistory = defineCommand({
  id: "finance.budget.history",
  summary: "How well limits held over the last months: % of limit per month and per top category",
  input: z.object({
    months: z.number().int().min(1).max(36).default(6),
    month: monthInput.optional().describe("last month of the range; this month"),
    top: z.number().int().min(1).max(8).default(3),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<BudgetHistory> => {
    const thisMonth = todayOf(ctx).slice(0, 7);
    const end = input.month ?? thisMonth;
    const first = addMonths(end, -(input.months - 1));
    const months = monthRange(first, end);
    const { baseCurrency } = await readSettings(ctx);
    const all = await latestBudgets(ctx);
    const idx = await categoryIndex(ctx);
    const rows = await bucketTotals(
      ctx,
      "expense",
      dayOf(first, 1),
      dayOf(end, daysInMonth(end)),
      "month",
    );
    const spent = new Map<string, Map<string, number>>();
    const catTotals = new Map<string, number>();
    for (const r of rows) {
      const k = spendKey(idx.top(r.categoryId));
      const m = spent.get(r.bucket) ?? new Map<string, number>();
      m.set(k, (m.get(k) ?? 0) + r.sumMinor);
      spent.set(r.bucket, m);
      catTotals.set(k, (catTotals.get(k) ?? 0) + r.sumMinor);
    }
    const topKeys = [...catTotals.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, input.top)
      .map(([k]) => k);

    const out: BudgetHistoryMonth[] = months.map((month) => {
      const { rows: limits } = resolveBudgets(all, month);
      const s = spent.get(month) ?? new Map<string, number>();
      const spentMinor = [...s.values()].reduce((a, v) => a + v, 0);
      const total = limits.get(TOTAL)?.limitMinor ?? null;
      const catSum = [...limits.entries()]
        .filter(([k]) => k !== TOTAL)
        .reduce((a, [, b]) => a + b.limitMinor, 0);
      const limit = total ?? (catSum > 0 ? catSum : null);
      return {
        month,
        complete: month < thisMonth,
        limitMinor: limit,
        spentMinor,
        pctBp: limit === null ? null : shareBp(spentMinor, limit),
        over: limit !== null && spentMinor > limit,
        categories: topKeys.map((k) => {
          const cl = k === NONE ? null : (limits.get(k)?.limitMinor ?? null);
          const sp = s.get(k) ?? 0;
          return {
            categoryId: k === NONE ? null : k,
            spentMinor: sp,
            limitMinor: cl,
            pctBp: cl === null ? null : shareBp(sp, cl),
          };
        }),
      };
    });
    const done = out.filter((m) => m.complete);
    const basis = done.length > 0 ? done : out;
    const sum = basis.reduce((a, m) => a + m.spentMinor, 0);
    return {
      baseCurrency,
      months: out,
      top: topKeys.map((k) => idx.ref(k === NONE ? null : k)),
      averageSpentMinor:
        basis.length > 0 ? Number(divRoundHalfEven(BigInt(sum), BigInt(basis.length))) : 0,
      limitMinor: out.at(-1)?.limitMinor ?? null,
    };
  },
});
