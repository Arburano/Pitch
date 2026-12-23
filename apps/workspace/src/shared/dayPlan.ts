import type {
  BlockKind,
  DayBlock,
  DayPlanResult,
  PlanBlock,
  PlanItem,
  PlanOverflow,
  TaskView,
} from "@study/workspace-module";
import { minutesOf, spanMin, uuidv5, wallOf } from "@study/workspace-module";
import type { TFunction } from "../i18n";

/**
 * Чиста логіка екранів «План дня» і «Шаблон дня» (W8e, docs/workspace/SCREENS.md §20–22):
 * рядки таймлайну від «зараз», перетини блоків, питання «що перенести на завтра?» і
 * повернення плану задачі після «Скасувати». Без React — покривається юніт-тестами.
 */

/** Розмова «План дня»: один id на всіх пристроях (питання планувальника, ранковий план). */
export const PLAN_THREAD_KEY = "ws:plan-thread";
export const planThreadId = () => uuidv5(PLAN_THREAD_KEY);

/** Іконки видів блоку (Material Symbols). */
export const KIND_ICON: Record<BlockKind, string> = {
  sleep: "bedtime",
  work: "work",
  focus: "filter_center_focus",
  gym: "fitness_center",
  meal: "restaurant",
  commute: "directions_car",
  free: "wb_sunny",
  custom: "category",
};

/** Порядок видів у шторці блоку. */
export const KIND_ORDER: readonly BlockKind[] = [
  "focus",
  "work",
  "gym",
  "meal",
  "commute",
  "free",
  "custom",
  "sleep",
];

/** Види, у які планувальник ставить задачі (там є сенс у підказках і проєктах). */
export const TASK_KINDS: readonly BlockKind[] = ["focus", "work", "free", "commute"];

export type TimelineRow =
  | { kind: "block"; block: PlanBlock; items: PlanItem[] }
  | { kind: "item"; item: PlanItem };

export interface Timeline {
  /** Минулі рядки (закінчились до «зараз») — згорнуті в один. */
  past: TimelineRow[];
  /** Блок, що йде зараз (або null). */
  current: TimelineRow | null;
  upcoming: TimelineRow[];
}

const startOf = (r: TimelineRow) =>
  Date.parse(r.kind === "block" ? r.block.startAt : r.item.startAt);
const endOf = (r: TimelineRow) => Date.parse(r.kind === "block" ? r.block.endAt : r.item.endAt);

/**
 * Рядки таймлайну: блоки з поставленими в них задачами + закріплені задачі поза блоками,
 * за часом; поділ на минуле / зараз / далі відносно `now` (мс UTC).
 */
export function buildTimeline(
  plan: Pick<DayPlanResult, "blocks" | "items">,
  now: number,
): Timeline {
  const byBlock = new Map<string, PlanItem[]>();
  const loose: PlanItem[] = [];
  for (const it of plan.items) {
    if (it.blockId && plan.blocks.some((b) => b.id === it.blockId)) {
      const list = byBlock.get(it.blockId) ?? [];
      list.push(it);
      byBlock.set(it.blockId, list);
    } else loose.push(it);
  }
  const rows: TimelineRow[] = [
    ...plan.blocks.map((block) => ({
      kind: "block" as const,
      block,
      items: (byBlock.get(block.id) ?? []).sort(
        (a, b) => Date.parse(a.startAt) - Date.parse(b.startAt),
      ),
    })),
    ...loose.map((item) => ({ kind: "item" as const, item })),
  ].sort((a, b) => startOf(a) - startOf(b) || endOf(a) - endOf(b));
  const past: TimelineRow[] = [];
  const upcoming: TimelineRow[] = [];
  let current: TimelineRow | null = null;
  for (const r of rows) {
    if (endOf(r) <= now) past.push(r);
    else if (startOf(r) <= now && !current && r.kind === "block") current = r;
    else upcoming.push(r);
  }
  return { past, current, upcoming };
}

/** Межі згорнутого минулого: «08:00–17:30». */
export function pastRange(past: readonly TimelineRow[], timeZone: string): string | null {
  if (!past.length) return null;
  const s = Math.min(...past.map(startOf));
  const e = Math.max(...past.map(endOf));
  return `${wallOf(s, timeZone).time}–${wallOf(e, timeZone).time}`;
}

/** Хвилини між двома HH:MM блоку (через північ — додатні). */
export const blockMinutes = (b: Pick<DayBlock, "start" | "end">) => spanMin(b.start, b.end);

/** Хвилини фокус-блоків шаблону в день тижня (`weekday` 1–7; без нього — без фільтра `days`). */
export function focusMinutes(blocks: readonly DayBlock[], weekday?: number): number {
  return blocks
    .filter((b) => b.kind === "focus" && (!weekday || !b.days || b.days.includes(weekday)))
    .reduce((n, b) => n + blockMinutes(b), 0);
}

/** Інтервали блоку у хвилинах від початку дня; сон через північ — два шматки. */
function ranges(b: Pick<DayBlock, "start" | "end">): [number, number][] {
  const s = minutesOf(b.start);
  const e = minutesOf(b.end);
  if (e > s) return [[s, e]];
  return [
    [s, 1440],
    [0, e],
  ];
}

/**
 * Id блоків, що перетинаються з іншими в якийсь день тижня (`weekdays` шаблону; порожньо —
 * будь-який день, як для правки одного дня). Та сама логіка, що й `validateBlocks` модуля,
 * але повертає всі учасників, щоб підсвітити обидва блоки.
 */
export function overlappingBlocks(
  blocks: readonly Pick<DayBlock, "id" | "start" | "end" | "days">[],
  weekdays: readonly number[],
): Set<string> {
  const out = new Set<string>();
  const days = weekdays.length ? weekdays : [1, 2, 3, 4, 5, 6, 7];
  for (const d of days) {
    const active = blocks.filter((b) => !b.days || b.days.includes(d));
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        if (!a || !b) continue;
        const hit = ranges(a).some(([as, ae]) => ranges(b).some(([bs, be]) => as < be && bs < ae));
        if (hit) {
          out.add(a.id);
          out.add(b.id);
        }
      }
    }
  }
  return out;
}

/** Блок порожній або (не сон) іде через північ — «Зберегти» неактивне. */
export function blockTimeProblem(b: Pick<DayBlock, "kind" | "start" | "end">): boolean {
  if (b.start === b.end) return true;
  return minutesOf(b.end) < minutesOf(b.start) && b.kind !== "sleep";
}

/** Блоки дня для `ws.day.blocks.set` з розрахованого плану (без блоку з Sport — він з Sport). */
export function dayBlocksOf(plan: Pick<DayPlanResult, "blocks">): DayBlock[] {
  return plan.blocks
    .filter((b) => b.source !== "sport")
    .map((b) => ({
      id: b.id,
      kind: b.kind,
      start: b.start,
      end: b.end,
      ...(b.label ? { label: b.label } : {}),
      ...(b.projectIds.length ? { projectIds: b.projectIds } : {}),
      ...(TASK_KINDS.includes(b.kind) && b.kind !== "commute" ? { nudge: b.nudge } : {}),
    }));
}

/** Замінити блок за id (або додати новий) / прибрати його. */
export function editBlocks(
  blocks: readonly DayBlock[],
  block: DayBlock,
  op: "save" | "delete",
): DayBlock[] {
  const rest = blocks.filter((b) => b.id !== block.id);
  if (op === "delete") return rest;
  const at = blocks.findIndex((b) => b.id === block.id);
  if (at < 0) return [...rest, block];
  const out = [...blocks];
  out[at] = block;
  return out;
}

/** Вхід `ws.task.update`, що повертає план задачі як був (для «Скасувати» в тості). */
export function restorePlanInput(task: Pick<TaskView, "id" | "planDate" | "planTime">): {
  id: string;
  planDate: string | null;
  planTime?: string;
} {
  return {
    id: task.id,
    planDate: task.planDate,
    ...(task.planDate && task.planTime ? { planTime: task.planTime } : {}),
  };
}

/** Найбільше варіантів питання (`agent.ask`: 2…6) — одне місце лишаємо «Нічого не переносити». */
const MAX_TASK_OPTIONS = 5;
/** Обмеження довжини назви варіанта в `agent.ask`. */
const LABEL_MAX = 40;

export const clip = (s: string, max: number) =>
  s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;

export interface OverflowQuestionText {
  question: string;
  /** Повідомлення агента над карткою. */
  text: string;
  threadTitle: string;
  /** Рядок наслідку варіанта: «~1 год · P4 → завтра». */
  detail(o: PlanOverflow): string;
  keep: string;
  keepDetail: string;
}

/**
 * Питання планувальника «що перенести на завтра?» (`agent.question.create`, без LLM): кожна
 * задача, що не вмістилась, — варіант із дією `ws.day.move { to: tomorrow }` (вибір =
 * підтвердження), плюс «Нічого не переносити». `id` стабільний для того самого набору задач.
 */
export async function overflowQuestion(
  date: string,
  overflow: readonly PlanOverflow[],
  threadId: string,
  text: OverflowQuestionText,
): Promise<Record<string, unknown>> {
  const unique = overflow.filter((o, i) => overflow.findIndex((x) => x.taskId === o.taskId) === i);
  const tasks = unique.slice(0, MAX_TASK_OPTIONS);
  const ids = tasks.map((o) => o.taskId).sort();
  const lowest = [...tasks].sort((a, b) => a.score - b.score)[0];
  return {
    id: await uuidv5(`ws:overflow:${date}:${ids.join(",")}`),
    threadId,
    threadTitle: text.threadTitle,
    text: text.text,
    origin: "planner",
    question: text.question,
    multi: true,
    options: [
      ...tasks.map((o, i) => ({
        id: `t${i + 1}`,
        label: clip(o.title, LABEL_MAX),
        detail: clip(text.detail(o), 120),
        action: { command: "ws.day.move", input: { taskId: o.taskId, to: "tomorrow" } },
      })),
      { id: "keep", label: clip(text.keep, LABEL_MAX), detail: text.keepDetail },
    ],
    ...(lowest ? { defaultId: `t${tasks.indexOf(lowest) + 1}` } : {}),
  };
}

/** Найближчі «круглі» часи сьогодні від `now` (крок 30 хв) — варіанти «Зробити раніше…». */
export function earlierSlots(now: number, timeZone: string, before: string, n = 3): string[] {
  const nowMin = minutesOf(wallOf(now, timeZone).time);
  const limit = minutesOf(before);
  const out: string[] = [];
  for (let m = Math.ceil((nowMin + 1) / 30) * 30; m < limit && out.length < n; m += 30) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  return out;
}

/** Назва блоку: власний підпис або вид («Фокус · Англійська»). */
export function blockTitle(b: Pick<PlanBlock, "kind" | "label">, t: TFunction): string {
  const kind = t(`kind.${b.kind}`);
  if (!b.label || b.label === kind) return kind;
  return b.kind === "focus" ? `${kind} · ${b.label}` : b.label;
}
