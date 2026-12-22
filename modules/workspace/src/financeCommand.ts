// Finance у «Сьогодні»: найближчі списання й витрати місяця. Лише читання — рядки `fin_*`
// приходять синхронізацією; правила бюджету й дат підписок — ті самі, що у Finance.
import { defineCommand } from "@study/commands";
import { createRepository, schema } from "@study/db";
import {
  budgetMonth,
  type FinanceCtx,
  occurrencesBetween,
  readSettings,
} from "@study/finance-module";
import { z } from "zod";
import { timeZoneOf, type WorkspaceCtx } from "./context";
import { addDays, localDateOf } from "./dates";
import { WorkspaceError } from "./errors";

export interface FinanceCharge {
  id: string;
  title: string;
  /** YYYY-MM-DD, від сьогодні. */
  date: string;
  amountMinor: number;
  currency: string;
}

export interface FinanceToday {
  today: string;
  /** Списання підписок від сьогодні на `days` днів уперед, найближчі перші. */
  charges: FinanceCharge[];
  /** YYYY-MM. */
  month: string;
  baseCurrency: string;
  spentMinor: number;
  /** Ліміт місяця; null — бюджет не задано. */
  limitMinor: number | null;
  over: boolean;
}

export const financeToday = defineCommand({
  id: "ws.finance.today",
  summary:
    "From Finance: subscription charges in the coming days and this month's spending vs the budget; null when Finance has no data",
  input: z.object({ days: z.number().int().min(0).max(31).default(7) }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<FinanceToday | null> => {
    if (ctx.caller === "agent") {
      throw new WorkspaceError("forbidden", "Finance data is not available to the agent");
    }
    const fin: FinanceCtx = { store: ctx.store, now: ctx.now, timeZone: timeZoneOf(ctx) };
    // Finance завжди має базову валюту: немає її — даних ще не було.
    if (!(await readSettings(fin)).set.includes("baseCurrency")) return null;
    const today = localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
    const until = addDays(today, input.days);
    const subs = await createRepository(ctx.store, schema.finSubscription).list();
    const charges = subs
      .filter((s) => s.active)
      .flatMap((s) =>
        // Дату в минулому Finance пересуне, коли його відкриють; тут — наступна за розкладом.
        occurrencesBetween(s.nextChargeOn, s.period, s.every, today, until).map((date) => ({
          id: `${s.id}:${date}`,
          title: s.title,
          date,
          amountMinor: s.amountMinor,
          currency: s.currency,
        })),
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    const b = await budgetMonth.run({}, fin);
    return {
      today,
      charges,
      month: b.month,
      baseCurrency: b.baseCurrency,
      spentMinor: b.spentMinor,
      limitMinor: b.limitMinor,
      over: b.over,
    };
  },
});
