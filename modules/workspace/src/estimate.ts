import { defineCommand } from "@study/commands";
import { z } from "zod";
import { repos, type Task, type WorkspaceCtx } from "./context";
import { elapsedMs } from "./timer";

/** Скільки часу займе задача без оцінки — за схожими виконаними, без моделі й мережі. */
export type EstimateBasis = "same" | "similar" | "project";

export interface EstimateSuggestion {
  taskId: string;
  minutes: number;
  /** Та сама задача раніше, схожа назва або решта задач проєкту. */
  basis: EstimateBasis;
  /** Скільки виконаних задач за цим стоїть. */
  samples: number;
}

type EstimateTask = Pick<Task, "id" | "title" | "projectId" | "status" | "estimateMin">;

/** Коротший запис таймера — це випадковий старт, а не тривалість. */
const MIN_TRACKED_MS = 3 * 60_000;
const MIN_SUGGEST = 5;
const MAX_SUGGEST = 240;
/** Менше — проєкт ще нічого не каже про тривалість. */
const PROJECT_SAMPLES = 3;
/** Частка спільних слів, від якої назви схожі. */
const SIMILAR = 0.5;
/** Українські й англійські закінчення відпадають: «урок» ~ «уроки», «оплатити» ~ «оплата». */
const STEM = 4;

const words = (title: string): string[] => [
  ...new Set(
    title
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 2)
      .map((w) => w.slice(0, STEM)),
  ),
];

function similarity(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const shared = a.filter((w) => b.includes(w)).length;
  return (2 * shared) / (a.length + b.length);
}

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

const round5 = (min: number) =>
  Math.min(MAX_SUGGEST, Math.max(MIN_SUGGEST, Math.round(min / 5) * 5));

/** Оцінки для відкритих задач, у яких її немає; `trackedMs` — час таймера за id задачі. */
export function suggestEstimates(
  tasks: readonly EstimateTask[],
  trackedMs: ReadonlyMap<string, number>,
): EstimateSuggestion[] {
  const past = tasks.flatMap((t) => {
    if (t.status !== "done") return [];
    const ms = trackedMs.get(t.id) ?? 0;
    // Виміряне точніше за колишню оцінку.
    const minutes = ms >= MIN_TRACKED_MS ? ms / 60_000 : t.estimateMin;
    return minutes ? [{ projectId: t.projectId, words: words(t.title), minutes }] : [];
  });
  const out: EstimateSuggestion[] = [];
  for (const t of tasks) {
    if (t.estimateMin !== null || (t.status !== "todo" && t.status !== "doing")) continue;
    const mine = words(t.title);
    const scored = past.map((p) => ({ ...p, like: similarity(mine, p.words) }));
    const same = scored.filter((p) => p.like === 1);
    const similar = scored.filter((p) => p.like >= SIMILAR);
    const project = t.projectId ? scored.filter((p) => p.projectId === t.projectId) : [];
    const [basis, from] = same.length
      ? (["same", same] as const)
      : similar.length
        ? (["similar", similar] as const)
        : (["project", project.length >= PROJECT_SAMPLES ? project : []] as const);
    if (from.length === 0) continue;
    out.push({
      taskId: t.id,
      minutes: round5(median(from.map((p) => p.minutes))),
      basis,
      samples: from.length,
    });
  }
  return out;
}

export const taskEstimates = defineCommand({
  id: "ws.task.estimates",
  summary:
    "Suggested minutes for open tasks without an estimate, from how long similar finished tasks took",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: WorkspaceCtx): Promise<EstimateSuggestion[]> => {
    const r = repos(ctx);
    const tracked = new Map<string, number>();
    const now = ctx.now().getTime();
    for (const e of await r.timeEntries.list()) {
      if (!e.taskId || e.endedAt === null) continue;
      tracked.set(e.taskId, (tracked.get(e.taskId) ?? 0) + elapsedMs(e, now));
    }
    return suggestEstimates(await r.tasks.list(), tracked);
  },
});
