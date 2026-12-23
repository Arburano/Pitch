import { defineCommand, type RunMeta } from "@study/commands";
import { z } from "zod";
import { repos, timeZoneOf, type WorkspaceCtx } from "./context";
import { addDays, localDateOf } from "./dates";
import { computeDay } from "./day";
import { WorkspaceError } from "./errors";
import {
  activeCheckin,
  CHECKIN_KINDS,
  CHECKIN_MAX_MIN,
  CHECKIN_MIN,
  type Checkin,
  lastCheckin,
  type Presence,
  presenceAt,
} from "./presence";
import { isAgent } from "./usageCommands";

const TEXT_MAX = 200;
const sourceInput = z.enum(["app", "notification"]).default("app");

/** Чим зайнятий власник, каже лише він сам. */
function ownerOnly(ctx: WorkspaceCtx, meta?: RunMeta) {
  if (isAgent(ctx, meta)) {
    throw new WorkspaceError("forbidden", "Only the owner says what they are busy with");
  }
}

export const readCheckin = async (ctx: WorkspaceCtx): Promise<Checkin | null> =>
  lastCheckin(await repos(ctx).checkins.list());

/** «Завершити»: рядок `clear`, якщо є що завершувати (і це один із `kinds`). */
export async function endCheckin(
  ctx: WorkspaceCtx,
  source: "app" | "notification",
  kinds: readonly Checkin["kind"][] = CHECKIN_KINDS,
): Promise<void> {
  const now = ctx.now();
  const last = activeCheckin(await readCheckin(ctx), now.getTime());
  if (!last || !kinds.includes(last.kind)) return;
  const at = now.toISOString();
  await repos(ctx).checkins.insert({ kind: "clear", text: null, startedAt: at, until: at, source });
}

export const checkinAdd = defineCommand({
  id: "ws.checkin.add",
  summary:
    "Say what you are doing: working on something else, resting, or do not disturb; replaces the previous one",
  input: z.object({
    kind: z.enum(CHECKIN_KINDS),
    minutes: z
      .number()
      .int()
      .min(1)
      .max(CHECKIN_MAX_MIN)
      .optional()
      .describe("default: 30 for rest, 60 otherwise"),
    text: z.string().trim().max(TEXT_MAX).optional().describe("what you work on (kind working)"),
    source: sourceInput,
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<Checkin> => {
    ownerOnly(ctx, meta);
    const now = ctx.now().getTime();
    const minutes = input.minutes ?? CHECKIN_MIN[input.kind];
    const row = {
      kind: input.kind,
      text: input.kind === "working" ? input.text || null : null,
      startedAt: new Date(now).toISOString(),
      until: new Date(now + minutes * 60_000).toISOString(),
    };
    await repos(ctx).checkins.insert({ ...row, source: input.source });
    return row;
  },
});

export const checkinClear = defineCommand({
  id: "ws.checkin.clear",
  summary: "End the current rest / do not disturb / working state now",
  input: z.object({ source: sourceInput }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<Checkin | null> => {
    ownerOnly(ctx, meta);
    await endCheckin(ctx, input.source);
    return readCheckin(ctx);
  },
});

export interface PresenceResult extends Presence {
  /** Останній стан, зокрема вже завершений; агент його не отримує. */
  checkin?: Checkin | null;
}

/** Агенту — лише стан і причина: власний текст «Працюю над…» моделі не передається. */
export const dayPresence = defineCommand({
  id: "ws.day.presence",
  summary:
    "Whether the user is busy, idle or unknown right now, why and until when (timer, rest, do not disturb, day block)",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: WorkspaceCtx, meta): Promise<PresenceResult> => {
    const nowMs = ctx.now().getTime();
    const date = localDateOf(nowMs, timeZoneOf(ctx));
    // Нічого не пише: як `agent`, розрахунок дня не створює типових шаблонів.
    const readOnly: WorkspaceCtx = { ...ctx, caller: "agent" };
    const lastNight = (await computeDay(readOnly, addDays(date, -1))).plan.blocks.filter(
      (b) => b.kind === "sleep",
    );
    const r = repos(ctx);
    const checkin = await readCheckin(ctx);
    const done = (await r.tasks.list()).flatMap((t) =>
      t.status === "done" && t.completedAt !== null ? [t.completedAt] : [],
    );
    const presence = presenceAt({
      nowMs,
      timerRunning: (await r.timeEntries.list()).some(
        (e) => e.endedAt === null && e.pausedAt === null,
      ),
      checkin,
      lastDoneAt: done.length ? done.reduce((a, b) => Math.max(a, b)) : null,
      blocks: [...lastNight, ...(await computeDay(readOnly, date)).plan.blocks],
    });
    return isAgent(ctx, meta) ? presence : { ...presence, checkin };
  },
});

export const presenceCommands = [checkinAdd, checkinClear, dayPresence];
