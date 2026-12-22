// Плитки «З інших додатків» в «Огляді»: підсумок Finance, Sport і Study за період. Лише читання —
// рядки приходять синхронізацією (Archive — не звідси: він на самому пристрої).
import { defineCommand } from "@study/commands";
import { createRepository, schema } from "@study/db";
import { bucketTotals, type FinanceCtx, readSettings } from "@study/finance-module";
import { z } from "zod";
import { timeZoneOf, type WorkspaceCtx } from "./context";
import { DATE_RE, isValidDate, localDateOf, periodOf } from "./dates";
import { REVIEW_PERIODS } from "./review";

export interface ReviewApps {
  from: string;
  to: string;
  /** `null` — даних Finance немає; агентові — завжди `null` (гроші не йдуть у модель). */
  finance: { spentMinor: number; currency: string } | null;
  /** Завершені тренування; `null` — у Sport немає ні плану, ні тренувань. */
  sport: { workouts: number } | null;
  /** Перегляд і тренування, хв (ціле); `null` — журналу Study немає. */
  study: { minutes: number } | null;
}

export const reviewApps = defineCommand({
  id: "ws.review.apps",
  summary:
    "Other apps in a day, week or month: finished workouts (Sport) and minutes learned (Study); null = no data. Money is never given to the agent",
  input: z.object({
    period: z.enum(REVIEW_PERIODS).default("week"),
    date: z
      .string()
      .regex(DATE_RE, "YYYY-MM-DD")
      .refine(isValidDate, "no such date")
      .optional()
      .describe("any day inside the period, default today"),
  }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx): Promise<ReviewApps> => {
    const tz = timeZoneOf(ctx);
    const { from, to } = periodOf(input.period, input.date ?? localDateOf(ctx.now().getTime(), tz));
    const inPeriod = (date: string) => date >= from && date <= to;

    let finance: ReviewApps["finance"] = null;
    if (ctx.caller !== "agent") {
      const fin: FinanceCtx = { store: ctx.store, now: ctx.now, timeZone: tz };
      const settings = await readSettings(fin);
      // Finance завжди має базову валюту: немає її — даних ще не було.
      if (settings.set.includes("baseCurrency")) {
        const rows = await bucketTotals(fin, "expense", from, to, "month");
        finance = {
          spentMinor: rows.reduce((a, r) => a + r.sumMinor, 0),
          currency: settings.baseCurrency,
        };
      }
    }

    const [workouts, plans, activity] = await Promise.all([
      createRepository(ctx.store, schema.spWorkout).list(),
      createRepository(ctx.store, schema.spPlan).list(),
      createRepository(ctx.store, schema.activityLog).list(),
    ]);
    return {
      from,
      to,
      finance,
      sport:
        workouts.length || plans.length
          ? {
              workouts: workouts.filter((w) => w.status === "done" && inPeriod(w.localDate)).length,
            }
          : null,
      study: activity.length
        ? {
            minutes: Math.round(
              activity.reduce(
                (a, x) => a + (x.minutes > 0 && inPeriod(localDateOf(x.at, tz)) ? x.minutes : 0),
                0,
              ),
            ),
          }
        : null,
    };
  },
});
