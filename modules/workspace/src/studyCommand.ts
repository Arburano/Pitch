// Study у «Сьогодні»: хвилини навчання, серія днів і що дивилися останнім. Лише читання —
// рядки приходять синхронізацією. Картки повторення Study не читаємо: Workspace не синхронізує їхні таблиці.
import { defineCommand } from "@study/commands";
import { createRepository, schema } from "@study/db";
import { z } from "zod";
import { timeZoneOf, type WorkspaceCtx } from "./context";
import { addDays, localDateOf } from "./dates";

/** Недивлене довше вже не «продовжити». */
const CONTINUE_DAYS = 14;

export interface StudyToday {
  /** Перегляд і тренування за сьогодні, хв (один знак після коми). */
  minutes: number;
  /** Днів поспіль із навчанням; сьогодні без нього серію ще не обриває. */
  streak: number;
  /** Останнє недодивлене відео; агентові назва не передається. */
  next: { title: string; positionMs: number; durationMs: number | null } | null;
}

export const studyToday = defineCommand({
  id: "ws.study.today",
  summary: "From Study: minutes learned today and the day streak; null when Study has no data",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: WorkspaceCtx): Promise<StudyToday | null> => {
    const tz = timeZoneOf(ctx);
    const now = ctx.now().getTime();
    const today = localDateOf(now, tz);
    const [activity, progress] = await Promise.all([
      createRepository(ctx.store, schema.activityLog).list(),
      createRepository(ctx.store, schema.mediaProgress).list(),
    ]);
    if (activity.length === 0 && progress.length === 0) return null;

    const byDay = new Map<string, number>();
    for (const a of activity) {
      if (a.minutes <= 0) continue;
      const day = localDateOf(a.at, tz);
      byDay.set(day, (byDay.get(day) ?? 0) + a.minutes);
    }
    let streak = 0;
    for (let d = byDay.has(today) ? today : addDays(today, -1); byDay.has(d); d = addDays(d, -1)) {
      streak++;
    }

    let next: StudyToday["next"] = null;
    const last = progress
      .map((p) => ({ ...p, at: p.lastWatchedAt ?? p.updatedAt }))
      .filter((p) => !p.finished && p.at >= now - CONTINUE_DAYS * 86_400_000)
      .sort((a, b) => b.at - a.at)[0];
    if (last && ctx.caller !== "agent") {
      const episode = await createRepository(ctx.store, schema.mediaEpisode).get(last.episodeId);
      const item =
        episode && (await createRepository(ctx.store, schema.media).get(episode.mediaId));
      if (episode && item) {
        next = {
          title: item.title,
          positionMs: last.positionMs,
          durationMs: episode.durationMs,
        };
      }
    }
    return { minutes: Math.round((byDay.get(today) ?? 0) * 10) / 10, streak, next };
  },
});
