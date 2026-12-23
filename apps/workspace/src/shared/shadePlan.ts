import {
  addDays,
  type DayPlanResult,
  localDateOf,
  PLACEABLE_KINDS,
  type PlanItem,
  type PlanOverflow,
  type PlanReason,
  type TaskView,
  zonedToUtc,
} from "@study/workspace-module";
import type { Locale, TFunction } from "../i18n";
import type { DayNote, DaySlot, MorningNote, ReminderNote } from "../platform/notify";
import { eveningNotes } from "./evening";
import { EMPTY_LOG, tickDay } from "./shadeDay";

/**
 * План дня → розклад шторки (W8f): задачі з часом на кілька днів уперед, ранковий план, тихі
 * години. Що з цього показати зараз, вирішує `shadeDay.ts` (на телефоні — його двійник Kotlin).
 */

/** Сьогодні + 3 дні вперед: застосунок можуть довго не відкривати. */
export const SHADE_DAYS = 4;
/** Найменша пауза між підказками (відповідь власника 2). */
export const MIN_NUDGE_GAP_MIN = 20;
/** «≈» — час порахував планувальник, а не поставив власник. */
export const APPROX = "≈";
/** Перерахований початок у цих межах від «зараз» — це та сама задача, що вже йде. */
const SAME_SLOT_MS = 10 * 60_000;
const NAME_MAX = 120;

const clip = (s: string) => (s.length > NAME_MAX ? `${s.slice(0, NAME_MAX - 1)}…` : s);

/** Без місця в плані, але саме на цей день (а не «колись, бо P1»). */
const TODAY_REASONS: readonly PlanReason[] = ["plan_date", "carried", "overdue", "due_today"];

export interface ShadePlanInput {
  /** Плани послідовних днів, перший — сьогодні. */
  plans: readonly DayPlanResult[];
  tasks: readonly { id: string; priority: number }[];
  /** Вечірній план: час, останній відкритий у застосунку, усі відкриті задачі й нотатки «Вхідних»; null — вимкнено. */
  evening?: { time: string; seen: string; tasks: readonly TaskView[]; notes: number } | null;
  projects: readonly { id: string; name: string }[];
  now: number;
  t: TFunction;
  locale: Locale;
  show: { task: boolean; morning: boolean; nudges: boolean };
  /** Розклад потрібен і без сповіщень: за ним показується вікно з планом (W8k). */
  focus?: boolean;
  /** Виконане сьогодні, у порядку виконання. */
  done?: readonly { id: string; title: string }[];
  /** Попередній надісланий розклад: задача, що вже почалась, не «починається» знову. */
  prev?: DayNote | null;
}

const isApprox = (s: DaySlot) => s.time?.startsWith(APPROX) ?? false;

/**
 * Планувальник щоразу ставить незакріплені задачі від «зараз», тож та, що вже йде, після
 * кожного відкриття застосунку отримувала б новий початок і новий дзвінок. Поки планувальник
 * і далі пропонує її першою (або вона вже не вміщається в день), лишаємо початий слот.
 */
function keepStarted(
  slots: DaySlot[],
  plan: DayPlanResult,
  prev: DayNote | null,
  now: number,
): DaySlot[] {
  const started = (prev?.slots ?? []).filter(
    (s) => s.start !== null && s.start <= now && s.until > now,
  );
  const last = started.reduce<DaySlot | null>(
    (a, s) => (a && (a.start ?? 0) >= (s.start ?? 0) ? a : s),
    null,
  );
  if (!last || !isApprox(last)) return slots;
  const start = last.start ?? 0;
  // Уже почалась пізніша (закріплена) задача — вона й поточна.
  if (slots.some((s) => !isApprox(s) && s.start !== null && s.start <= now && s.start > start)) {
    return slots;
  }
  const i = slots.findIndex(isApprox);
  const first = slots[i];
  if (first?.taskId === last.taskId) {
    if ((first.start ?? 0) - now > SAME_SLOT_MS) return slots;
    const fresh = last.end !== null && last.end > now ? last : first;
    const kept: DaySlot = {
      ...first,
      start: last.start,
      time: last.time,
      end: fresh.end,
      text: fresh.text,
      nudgeUntil: first.nudgeUntil ?? last.nudgeUntil,
    };
    return slots.map((s, j) => (j === i ? kept : s));
  }
  const over = plan.overflow.some((o) => o.taskId === last.taskId);
  if (over && !slots.some((s) => s.taskId === last.taskId)) return [last, ...slots];
  return slots;
}

function morningNote(
  plan: DayPlanResult,
  slots: readonly DaySlot[],
  now: number,
  t: TFunction,
  locale: Locale,
): MorningNote | null {
  if (!plan.morningAt || plan.status === "accepted" || !slots.length) return null;
  const at = Date.parse(plan.morningAt);
  if (at <= now) return null;
  const n = new Set(slots.map((s) => s.taskId)).size;
  const form = new Intl.PluralRules(locale).select(n);
  const title = t(
    form === "one"
      ? "notify.morningOne"
      : form === "few"
        ? "notify.morningFew"
        : "notify.morningMany",
    { n },
  );
  const first = slots[0] as DaySlot;
  const what = first.time ? `${first.time} · ${first.name}` : first.name;
  return { date: plan.date, at, title, text: t("notify.morningFirst", { task: what }) };
}

export function buildDayNote(input: ShadePlanInput): DayNote | null {
  const { plans, now, t, locale, show, evening } = input;
  const today = plans[0];
  if (!today || (!show.task && !show.morning && !input.focus && !evening)) return null;
  const tz = today.timeZone;
  const priority = new Map(input.tasks.map((x) => [x.id, x.priority]));
  const project = new Map(input.projects.map((p) => [p.id, p.name]));

  const about = (x: PlanItem | PlanOverflow) => {
    const p = priority.get(x.taskId);
    return [
      ...(x.projectId && project.has(x.projectId) ? [project.get(x.projectId)] : []),
      // P4 — звичайна задача, у рядку зайве.
      ...(p !== undefined && p < 4 ? [`P${p}`] : []),
    ];
  };

  const slots: DaySlot[] = [];
  const mornings: MorningNote[] = [];
  for (const plan of plans) {
    const dayStart = zonedToUtc(plan.date, null, tz);
    const until = zonedToUtc(addDays(plan.date, 1), null, tz);
    const from = plan.morningAt ? Date.parse(plan.morningAt) : dayStart;
    const nudged = new Set(plan.nudges.map((n) => n.blockId));
    const blockEnd = new Map(plan.blocks.map((b) => [b.id, Date.parse(b.endAt)]));
    let list = plan.items.map((i): DaySlot => {
      const end = Date.parse(i.endAt);
      // Кінець із типової тривалості — теж здогад, навіть коли початок поставив власник.
      const sure = i.pinned && !i.reasons.includes("default_estimate");
      const block = i.blockId && nudged.has(i.blockId) ? blockEnd.get(i.blockId) : undefined;
      return {
        taskId: i.taskId,
        start: Date.parse(i.startAt),
        end,
        time: i.pinned ? i.start : `${APPROX}${i.start}`,
        name: clip(i.title),
        text: [t("notify.taskUntil", { time: sure ? i.end : `${APPROX}${i.end}` }), ...about(i)]
          .filter(Boolean)
          .join(" · "),
        from,
        until,
        nudgeUntil: block === undefined ? null : Math.min(end, block),
      };
    });
    if (plan === today) list = keepStarted(list, plan, input.prev ?? null, now);
    if (!plan.blocks.some((b) => PLACEABLE_KINDS.includes(b.kind))) {
      // Немає шаблону — немає де ставити: задачі дня по черзі, без вигаданого часу.
      for (const o of plan.overflow) {
        if (!o.reasons.some((r) => TODAY_REASONS.includes(r))) continue;
        list.push({
          taskId: o.taskId,
          start: null,
          end: null,
          time: null,
          name: clip(o.title),
          text: [
            t(o.reasons.includes("overdue") ? "notify.taskOverdue" : "date.today"),
            ...about(o),
          ].join(" · "),
          from,
          until,
          nudgeUntil: null,
        });
      }
    }
    slots.push(...list);
    if (show.morning) {
      const m = morningNote(plan, list, now, t, locale);
      if (m) mornings.push(m);
    }
  }
  const gap = Math.max(MIN_NUDGE_GAP_MIN, today.nudge.cooldownMin) * 60_000;
  return {
    timeZone: tz,
    until: zonedToUtc(addDays((plans.at(-1) ?? today).date, 1), null, tz),
    tasks: show.task,
    nudgeGapMs: show.task && show.nudges ? gap : 0,
    quiet: plans.flatMap((p) =>
      p.quiet.map((q) => ({ from: Date.parse(q.startAt), to: Date.parse(q.endAt) })),
    ),
    slots,
    mornings,
    evenings: evening
      ? eveningNotes({
          days: plans,
          tasks: evening.tasks,
          notes: evening.notes,
          time: evening.time,
          timeZone: tz,
          now,
          t,
        })
      : [],
    eveningSeen: evening?.seen ?? "",
    done: (input.done ?? []).map((x) => ({
      taskId: x.id,
      name: clip(x.title),
      until: zonedToUtc(addDays(today.date, 1), null, tz),
    })),
  };
}

/** Дати планів для розкладу: сьогодні й далі. */
export function shadeDates(now: number, timeZone: string): string[] {
  const today = localDateOf(now, timeZone);
  return Array.from({ length: SHADE_DAYS }, (_, i) => addDays(today, i));
}

/**
 * Нагадування без тих, що збігаються з початком задачі в розкладі: про цей момент уже дзвонить
 * саме сповіщення задачі. Якщо в ту саму хвилину поточною буде інша задача — нагадування лишається.
 */
export function withoutSlotReminders(
  reminders: readonly ReminderNote[],
  day: DayNote | null,
): ReminderNote[] {
  if (!day?.tasks) return [...reminders];
  return reminders.filter((r) => {
    if (!day.slots.some((s) => s.taskId === r.taskId && s.start === r.at)) return true;
    const { task } = tickDay({ day, log: EMPTY_LOG, timer: null }, r.at, false, {
      taskNext: "",
      taskNotStarted: "",
    });
    return !(task?.taskId === r.taskId && task.alert);
  });
}

type Store = Pick<Storage, "getItem" | "setItem">;
export const SHADE_KEY = "workspace.notify.day";

/** Останній надісланий розклад (лише цей пристрій) — для `prev`; битий запис → null. */
export function readSentDay(storage: Store | null): DayNote | null {
  try {
    const v = JSON.parse(storage?.getItem(SHADE_KEY) ?? "null") as DayNote | null;
    return v && Array.isArray(v.slots) ? v : null;
  } catch {
    return null;
  }
}

export function writeSentDay(storage: Store | null, day: DayNote | null): void {
  storage?.setItem(SHADE_KEY, JSON.stringify(day));
}
