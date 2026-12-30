import { defineCommand } from "@study/commands";
import { eq } from "drizzle-orm";
import { schema } from "@study/db";
import { z } from "zod";
import { repos, type WorkspaceCtx } from "./context";
import { addDays, deviceTimeZone, localDateOf, zonedToUtc } from "./dates";
import {
  type BlockKind,
  isoWeekday,
  parseBlocks,
  templateForDate,
} from "./dayTemplate";
import { dayPlanId, listTemplates } from "./day";

/**
 * Найближчі пункти розпорядку: блоки шаблону дня (або правки дня) і повторювані задачі — сьогодні
 * й завтра. Для компактного віджета в «Сьогодні», на робочому столі ПК і телефоні.
 */
export interface RoutineItem {
  id: string;
  date: string;
  /** HH:MM; null — повторювана задача без часу. */
  time: string | null;
  endTime: string | null;
  /** Мс UTC початку / кінця (для задачі без часу — кінець доби). */
  startMs: number;
  endMs: number;
  source: "block" | "task";
  kind: BlockKind | "task";
  /** Назва задачі або власна назва блоку; порожньо — назву дає тип блоку. */
  title: string;
}

export async function routineNext(
  ctx: WorkspaceCtx,
  limit: number,
): Promise<RoutineItem[]> {
  const tz = ctx.timeZone ?? deviceTimeZone();
  const now = ctx.now().getTime();
  const today = localDateOf(now, tz);
  const templates = await listTemplates(ctx);
  const tasks = (await repos(ctx).tasks.list()).filter(
    (t) => t.repeatRule && (t.status === "todo" || t.status === "doing"),
  );
  const out: RoutineItem[] = [];
  for (const date of [today, addDays(today, 1)]) {
    const row = await ctx.store.db
      .select()
      .from(schema.wsDayPlan)
      .where(eq(schema.wsDayPlan.id, await dayPlanId(date)))
      .get();
    const weekday = isoWeekday(date);
    const blocks =
      row?.blocksJson && !row.isDeleted
        ? parseBlocks(row.blocksJson)
        : (templateForDate(templates, date)?.blocks ?? []).filter(
            (b) => !b.days || b.days.includes(weekday),
          );
    for (const b of blocks) {
      if (b.kind === "sleep") continue;
      out.push({
        id: `${date}:${b.id}`,
        date,
        time: b.start,
        endTime: b.end,
        startMs: zonedToUtc(date, b.start, tz),
        endMs: zonedToUtc(date, b.end, tz),
        source: "block",
        kind: b.kind,
        title: b.label ?? "",
      });
    }
    for (const t of tasks) {
      // Прострочена повторювана задача стоїть сьогодні без часу.
      const late = date === today && t.dueLocalDate !== null && t.dueLocalDate < today;
      if (t.dueLocalDate !== date && !late) continue;
      const time = late ? null : t.dueLocalTime;
      const startMs = zonedToUtc(date, time ?? "23:59", tz);
      out.push({
        id: `${date}:${t.id}`,
        date,
        time,
        endTime: null,
        startMs,
        endMs: time ? startMs + 3_600_000 : zonedToUtc(addDays(date, 1), "00:00", tz),
        source: "task",
        kind: "task",
        title: t.title,
      });
    }
  }
  return out
    .filter((x) => x.endMs > now)
    .sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title))
    .slice(0, limit);
}

export const routine = defineCommand({
  id: "ws.routine.next",
  summary: "The next routine items (day template blocks and repeating tasks) of today and tomorrow",
  input: z.object({ limit: z.number().int().min(1).max(30).default(4) }),
  mutates: false,
  run: (i, ctx: WorkspaceCtx) => routineNext(ctx, i.limit),
});
