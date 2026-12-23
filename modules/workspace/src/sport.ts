// Тренування з Sport у плані дня (W8g). Лише читання: `sp_plan`, `sp_plan_day`, `sp_workout`
// приходять синхронізацією, правила «що сьогодні» — ті самі, що в Sport.
import { type Row, schema } from "@study/db";
import { resolveToday } from "@study/sport-module/schedule";
import { and, eq } from "drizzle-orm";
import { timeZoneOf, type WorkspaceCtx } from "./context";
import { localDateOf, wallOf } from "./dates";
import type { SportDay, SportState } from "./planner";

type Workout = Row<typeof schema.spWorkout>;
const MIN = 60_000;
const DEFAULT_MIN = 75;
/** Довше — забута сесія (так само обмежує сигнал T2). */
const MAX_MIN = 180;

const clampMin = (m: number) => Math.min(MAX_MIN, Math.max(5, Math.ceil(m / 5) * 5));

/** Звична тривалість цього дня плану: медіана п'яти останніх сесій. */
function usualMinutes(workouts: readonly Workout[], dayId: string | null): number {
  const took = workouts
    .filter((w) => w.status === "done" && w.source === "session" && w.dayId === dayId)
    .filter((w) => w.startedAt !== null && w.endedAt !== null)
    .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
    .slice(0, 5)
    .map((w) => ((w.endedAt ?? 0) - (w.startedAt ?? 0)) / MIN)
    .filter((m) => m >= 20 && m <= MAX_MIN)
    .sort((a, b) => a - b);
  const mid = took[Math.floor(took.length / 2)];
  return mid === undefined ? DEFAULT_MIN : clampMin(mid);
}

/** Тренування на дату з синхронізованих даних Sport; `null` — плану й тренувань немає. */
export async function readSportDay(ctx: WorkspaceCtx, date: string): Promise<SportDay | null> {
  const { db } = ctx.store;
  const { spPlan, spPlanDay, spWorkout } = schema;
  const tz = timeZoneOf(ctx);
  const now = ctx.now().getTime();
  const workouts = await db.select().from(spWorkout).where(eq(spWorkout.isDeleted, false)).all();

  // Розпочате або зроблене цього дня — сильніше за план.
  const real = workouts
    .filter((w) => w.localDate === date && (w.status === "active" || w.status === "done"))
    .sort(
      (a, b) =>
        Number(b.status === "active") - Number(a.status === "active") ||
        (b.startedAt ?? 0) - (a.startedAt ?? 0),
    )[0];
  if (real) {
    const usual = usualMinutes(workouts, real.dayId);
    const state: SportState = real.status === "active" ? "active" : "done";
    // Внесене заднім числом має час запису, а не тренування.
    const timed =
      real.startedAt !== null &&
      real.source === "session" &&
      localDateOf(real.startedAt, tz) === date;
    if (!timed) return { label: real.title, minutes: usual, state };
    const from = real.startedAt as number;
    const minutes =
      state === "active"
        ? clampMin(Math.max(usual, (now - from) / MIN))
        : clampMin(((real.endedAt ?? from + usual * MIN) - from) / MIN);
    return { label: real.title, start: wallOf(from, tz).time, minutes, state };
  }

  const plans = await db
    .select()
    .from(spPlan)
    .where(and(eq(spPlan.status, "active"), eq(spPlan.isDeleted, false)))
    .all();
  // Два пристрої могли зробити активними різні плани — як у Sport, перемагає новіший.
  const plan = plans.sort((a, b) => (a.rev < b.rev ? 1 : -1))[0];
  if (!plan || (plan.startDate && date < plan.startDate)) return null;
  const days = await db
    .select()
    .from(spPlanDay)
    .where(and(eq(spPlanDay.planId, plan.id), eq(spPlanDay.isDeleted, false)))
    .all();
  if (days.length === 0) return null;
  const history = workouts.filter((w) => w.planId === plan.id && w.localDate <= date);
  const t = resolveToday(days, history, date);
  if (t.status !== "train") return { rest: true };
  if (history.some((w) => w.localDate === date && w.status === "skipped")) return { rest: true };
  const day = days.find((d) => d.id === t.dayId);
  const planned = { minutes: usualMinutes(workouts, t.dayId), state: "planned" as const };
  const label = day ? { label: day.nameUk ?? day.name } : {};
  if (t.mode === "weekday") return { ...planned, ...label };
  // Дні по черзі: яке тренування буде не сьогодні, залежить від того, що зробиться раніше.
  return { ...planned, slotOnly: true, ...(date <= localDateOf(now, tz) ? label : {}) };
}
