import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { type FinanceCtx, readSettings, timeZoneOf } from "./context";
import { dayOf, daysInMonth, localDateOf, MONTH_RE, prevMonth } from "./dates";
import { divRoundHalfEven } from "./money";

const { finTx } = schema;

export interface PeriodTotals {
  expenseMinor: number;
  incomeMinor: number;
  /** income − expense */
  netMinor: number;
  /** Усі операції, разом із переказами. */
  count: number;
}

export interface Change {
  deltaMinor: number;
  /** Зміна у відсотках з одним знаком (14.6) або null, якщо попереднє значення 0. */
  pct: number | null;
  /** Та сама зміна в базисних пунктах (1460 = 14,60%), ціле; null, якщо попереднє 0. */
  pctBp: number | null;
}

export interface MonthSummary extends PeriodTotals {
  month: string;
  baseCurrency: string;
  /** День місяця, до якого порівнюється попередній місяць (сьогодні — для поточного). */
  uptoDay: number;
  previous: PeriodTotals & { month: string; uptoDay: number };
  change: { expense: Change; income: Change; net: Change };
}

async function totals(ctx: FinanceCtx, from: string, to: string): Promise<PeriodTotals> {
  const rows = await ctx.store.db
    .select({
      kind: finTx.kind,
      sum: sql<number>`coalesce(sum(${finTx.baseAmountMinor}), 0)`,
      n: sql<number>`count(*)`,
    })
    .from(finTx)
    .where(and(eq(finTx.isDeleted, false), gte(finTx.localDate, from), lte(finTx.localDate, to)))
    .groupBy(finTx.kind)
    .all();
  const out = { expenseMinor: 0, incomeMinor: 0, netMinor: 0, count: 0 };
  for (const r of rows) {
    out.count += Number(r.n);
    if (r.kind === "expense") out.expenseMinor = Number(r.sum);
    if (r.kind === "income") out.incomeMinor = Number(r.sum);
  }
  out.netMinor = out.incomeMinor - out.expenseMinor;
  return out;
}

/** Відсоток у десятих рахується на BigInt (банківське округлення), без float. */
export function changeBetween(cur: number, prev: number): Change {
  const delta = cur - prev;
  if (prev === 0) return { deltaMinor: delta, pct: null, pctBp: null };
  const abs = BigInt(Math.abs(prev));
  const tenths = divRoundHalfEven(BigInt(delta) * 1000n, abs);
  return {
    deltaMinor: delta,
    pct: Number(tenths) / 10,
    pctBp: Number(divRoundHalfEven(BigInt(delta) * 10000n, abs)),
  };
}

export const summaryMonth = defineCommand({
  id: "finance.summary.month",
  summary: "Month totals in base currency and the change vs the previous month up to the same day",
  input: z.object({
    month: z.string().regex(MONTH_RE, "YYYY-MM").optional().describe("defaults to this month"),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<MonthSummary> => {
    const today = localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
    const thisMonth = today.slice(0, 7);
    const month = input.month ?? thisMonth;
    const days = daysInMonth(month);
    const uptoDay = month === thisMonth ? Number(today.slice(8)) : days;
    const prev = prevMonth(month);
    const prevUpto = Math.min(uptoDay, daysInMonth(prev));
    const cur = await totals(ctx, dayOf(month, 1), dayOf(month, days));
    const before = await totals(ctx, dayOf(prev, 1), dayOf(prev, prevUpto));
    const { baseCurrency } = await readSettings(ctx);
    return {
      month,
      baseCurrency,
      ...cur,
      uptoDay,
      previous: { month: prev, uptoDay: prevUpto, ...before },
      change: {
        expense: changeBetween(cur.expenseMinor, before.expenseMinor),
        income: changeBetween(cur.incomeMinor, before.incomeMinor),
        net: changeBetween(cur.netMinor, before.netMinor),
      },
    };
  },
});
