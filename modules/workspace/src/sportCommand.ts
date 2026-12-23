import { defineCommand } from "@study/commands";
import { z } from "zod";
import { timeZoneOf, type WorkspaceCtx } from "./context";
import { localDateOf } from "./dates";
import { computeDay } from "./day";
import type { SportState } from "./planner";
import { readSportDay } from "./sport";

export interface SportToday {
  state: SportState | "rest";
  label: string | null;
  start: string | null;
  end: string | null;
}

export const sportToday = defineCommand({
  id: "ws.sport.today",
  summary:
    "Today's workout from Sport (planned, active, done or rest); null when Sport has no data",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: WorkspaceCtx): Promise<SportToday | null> => {
    const date = localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
    const sport = await (ctx.sportDay ? ctx.sportDay(date) : readSportDay(ctx, date));
    if (!sport) return null;
    if ("rest" in sport) return { state: "rest", label: null, start: null, end: null };
    // Час — як у плані дня, але знімок не пишеться.
    const { plan } = await computeDay(ctx, date);
    const block = plan.blocks.find((b) => b.kind === "gym");
    return {
      state: sport.state ?? "planned",
      label: sport.label ?? null,
      start: block?.start ?? null,
      end: block?.end ?? null,
    };
  },
});
