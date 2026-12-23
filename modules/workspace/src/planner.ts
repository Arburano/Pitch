import { addDays, daysBetween, localDateOf, wallOf, zonedToUtc } from "./dates";
import {
  type BlockKind,
  COMMUTE_MAX_MIN,
  type DayBlock,
  type DayTemplateView,
  DEFAULT_NUDGE,
  hhmm,
  isoWeekday,
  minutesOf,
  type NudgeRules,
  PLACEABLE_KINDS,
} from "./dayTemplate";

/**
 * Детермінований планувальник дня (W8d, docs/workspace/PROACTIVE.md рішення 5): чиста функція
 * без мережі, LLM і годинника — «зараз» приходить у вводі, тож ті самі дані дають той самий
 * план на ПК і телефоні. Нічого не переносить сам: що не вмістилось — `overflow` з причиною.
 */

export const DEFAULT_ESTIMATE_MIN = 30;
/** Пауза між поставленими задачами. */
export const BUFFER_MIN = 5;
/** Найкоротша сесія, на які ділиться задача, довша за будь-який блок. */
export const MIN_PART_MIN = 25;
/** Підказок на блок щонайбільше. */
export const NUDGES_PER_BLOCK = 2;

const MIN = 60_000;
const DAY = 86_400_000;

/** Поля задачі, які потрібні планувальнику (підмножина рядка `ws_task`). */
export interface PlannerTask {
  id: string;
  title: string;
  projectId: string | null;
  parentId: string | null;
  status: "todo" | "doing" | "done" | "cancelled";
  priority: number;
  dueLocalDate: string | null;
  dueLocalTime: string | null;
  estimateMin: number | null;
  planDate: string | null;
  planTime: string | null;
  sortKey: string;
  createdAt: number;
  completedAt: number | null;
}

/**
 * Тренування з Sport на цей день (W8g): `rest` — у Sport день відпочинку (блоки `gym` шаблону
 * прибираються); інакше блок `gym` ставиться замість шаблонних. Немає даних Sport — `null`.
 */
export type SportDay =
  | { rest: true }
  | {
      /** Фактичний початок (тренування йде чи зроблене); немає — слот шаблону. */
      start?: string;
      /** Типово 75. */
      minutes?: number;
      label?: string;
      state?: SportState;
      /** План Sport без днів тижня: лише назвати спортзал шаблону, дня не вибирати. */
      slotOnly?: boolean;
    };
export type SportState = "planned" | "active" | "done";

export interface PlanDayInput {
  date: string;
  timeZone: string;
  /** «Зараз», мс UTC: минуле сьогоднішнього дня не заповнюється. */
  now: number;
  template: DayTemplateView | null;
  /** Правки дня (`ws_day_plan.blocks_json`); null — блоки шаблону. */
  blocks?: readonly DayBlock[] | null;
  /** Задачі, прибрані з цього дня (`skip_json`). */
  skip?: readonly string[];
  tasks: readonly PlannerTask[];
  sport?: SportDay | null;
  defaultEstimateMin?: number;
}

export interface PlanBlock {
  id: string;
  kind: BlockKind;
  label: string | null;
  start: string;
  end: string;
  startAt: string;
  endAt: string;
  projectIds: string[];
  nudge: boolean;
  source: "template" | "day" | "sport";
  /** Стан тренування — лише для блоку з Sport. */
  sport?: SportState;
}

/** Чому задача потрапила в план (коди для UI й пояснення агента). */
export type PlanReason =
  | "plan_date"
  | "carried"
  | "overdue"
  | "due_today"
  | "p1"
  | "due_soon"
  | "priority"
  | "pinned_plan_time"
  | "pinned_due_time"
  | "default_estimate";

export interface PlanItem {
  taskId: string;
  title: string;
  projectId: string | null;
  blockId: string | null;
  start: string;
  end: string;
  startAt: string;
  endAt: string;
  minutes: number;
  /** Задача, поділена на сесії: 1/2, 2/2. */
  part?: { n: number; of: number };
  pinned: boolean;
  status: "planned";
  score: number;
  reasons: PlanReason[];
  /** Закріплена задача перетинає: id блоків (sleep / gym / work), `quiet`, id інших закріплених. */
  conflicts: string[];
}

export type OverflowReason = "no_capacity" | "blocked_project" | "too_long";

export interface PlanOverflow {
  taskId: string;
  title: string;
  projectId: string | null;
  minutes: number;
  reason: OverflowReason;
  score: number;
  reasons: PlanReason[];
}

export interface PlanNudge {
  id: string;
  at: string;
  local: string;
  kind: "block_start" | "not_started";
  blockId: string;
  blockEnd: string;
  taskId: string;
}

export interface DayPlan {
  date: string;
  timeZone: string;
  weekday: number;
  templateId: string | null;
  templateName: string | null;
  /** Момент ранкового плану (`wake_time + morning_offset_min`), UTC ISO; без шаблону — null. */
  morningAt: string | null;
  blocks: PlanBlock[];
  quiet: { startAt: string; endAt: string }[];
  items: PlanItem[];
  overflow: PlanOverflow[];
  done: { taskId: string; title: string; completedAt: number }[];
  skipped: { taskId: string; title: string }[];
  /** Хвилини блоків для задач, що лишились від «зараз» (без закріплених, тихих годин, зайнятих блоків). */
  capacityMin: number;
  /** Хвилини поставлених (не закріплених) задач. */
  plannedMin: number;
  pinnedMin: number;
  /** Хвилини, що лишились вільними в блоках для задач. */
  freeMin: number;
  nudges: PlanNudge[];
  nudge: NudgeRules;
}

interface Interval {
  s: number;
  e: number;
}

const iso = (ms: number) => new Date(ms).toISOString();
const isOpen = (t: PlannerTask) => t.status === "todo" || t.status === "doing";

interface Effective {
  block: DayBlock;
  source: PlanBlock["source"];
  sport?: SportState;
}

/** Блоки перетинаються (у межах дня; кінець «до початку» — після півночі). */
function clash(a: Pick<DayBlock, "start" | "end">, b: Pick<DayBlock, "start" | "end">): boolean {
  const iv = (x: Pick<DayBlock, "start" | "end">) => {
    const s = minutesOf(x.start);
    const e = minutesOf(x.end);
    return { s, e: e <= s ? e + 1440 : e };
  };
  return overlaps(iv(a), iv(b));
}

/** Коли спортзал, якщо часу немає ні в Sport, ні в шаблоні: останній вільний блок, що вміщає. */
function freeSlot(blocks: readonly DayBlock[], minutes: number): string {
  const fits = blocks
    .filter(
      (b) =>
        (b.kind === "free" || b.kind === "focus") &&
        minutesOf(b.end) - minutesOf(b.start) >= minutes,
    )
    .sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
  return fits.at(-1)?.start ?? "19:00";
}

/** Ефективні блоки дня: правки дня або шаблон (з фільтром `days`), поверх — тренування з Sport. */
function effectiveBlocks(input: PlanDayInput): Effective[] {
  const wd = isoWeekday(input.date);
  const tpl = input.template?.blocks ?? [];
  const onDay = (b: DayBlock) => !b.days || b.days.includes(wd);
  const own: Effective[] = input.blocks
    ? input.blocks.map((block) => ({ block, source: "day" as const }))
    : tpl.filter(onDay).map((block) => ({ block, source: "template" as const }));
  const sport = input.sport;
  if (!sport) return own;
  const training = "rest" in sport ? null : sport;
  const removed = own.filter((x) => x.block.kind === "gym");
  // Спортзал, який власник сам поставив на цей день, лишається; фактичне тренування — сильніше.
  if (input.blocks && removed.length > 0 && !training?.start) return own;
  if (training?.slotOnly && !training.start && removed.length === 0) return own;

  let out = own.filter((x) => x.block.kind !== "gym");
  if (training) {
    const slot = tpl.find((b) => b.kind === "gym" && onDay(b)) ?? tpl.find((b) => b.kind === "gym");
    const minutes = training.minutes ?? 75;
    const start =
      training.start ??
      slot?.start ??
      freeSlot(
        out.map((x) => x.block),
        minutes,
      );
    const gym: DayBlock = {
      id: "sport-gym",
      kind: "gym",
      start,
      end: hhmm(minutesOf(start) + minutes),
      label: training.label ?? slot?.label ?? "Sport",
    };
    // Вільний блок, повністю зайнятий тренуванням, у плані лише заважав би.
    out = out.filter(
      ({ block: b }) =>
        b.kind !== "free" ||
        minutesOf(b.start) < minutesOf(gym.start) ||
        minutesOf(b.end) > minutesOf(gym.start) + minutes,
    );
    out.push({ block: gym, source: "sport", sport: training.state ?? "planned" });
  }
  if (!input.blocks) {
    // Час звільненого слоту: те, що шаблон ставить там у дні без спортзалу.
    for (const b of tpl) {
      if (onDay(b) || b.kind === "gym") continue;
      if (!removed.some((x) => clash(x.block, b)) || out.some((x) => clash(x.block, b))) continue;
      out.push({ block: b, source: "template" });
    }
  }
  return out;
}

function intervalOf(date: string, b: { start: string; end: string }, tz: string): Interval {
  const s = zonedToUtc(date, b.start, tz);
  const crosses = minutesOf(b.end) <= minutesOf(b.start);
  const e = zonedToUtc(crosses ? addDays(date, 1) : date, b.end, tz);
  return { s, e };
}

/** Відняти інтервали `cuts` від `base` (обидва — відсортовані неперетинні не обов'язково). */
function subtract(base: Interval[], cuts: readonly Interval[]): Interval[] {
  let out = base;
  for (const c of cuts) {
    const next: Interval[] = [];
    for (const b of out) {
      if (c.e <= b.s || c.s >= b.e) {
        next.push(b);
        continue;
      }
      if (c.s > b.s) next.push({ s: b.s, e: c.s });
      if (c.e < b.e) next.push({ s: c.e, e: b.e });
    }
    out = next;
  }
  return out;
}

const overlaps = (a: Interval, b: Interval) => a.s < b.e && b.s < a.e;

interface Candidate {
  task: PlannerTask;
  group: number;
  score: number;
  reasons: PlanReason[];
  minutes: number;
}

function quietIntervals(input: PlanDayInput): Interval[] {
  const q = input.template?.quiet;
  if (!q) return [];
  const tz = input.timeZone;
  if (minutesOf(q.end) <= minutesOf(q.start)) {
    // Через північ: ніч перед днем і ніч після нього.
    return [intervalOf(addDays(input.date, -1), q, tz), intervalOf(input.date, q, tz)];
  }
  return [intervalOf(input.date, q, tz)];
}

export function planDay(input: PlanDayInput): DayPlan {
  const { date, timeZone: tz, now } = input;
  const defaultEstimate = input.defaultEstimateMin ?? DEFAULT_ESTIMATE_MIN;
  const today = localDateOf(now, tz);
  // Точка відліку «прострочено»: сьогодні для сьогодні й майбутнього, сама дата — для минулого.
  const ref = date.localeCompare(today) < 0 ? date : today; // рядки YYYY-MM-DD, не числа
  const skip = new Set(input.skip ?? []);
  const nudgeRules = input.template?.nudge ?? DEFAULT_NUDGE;

  // ── Блоки ──
  const blocks: (PlanBlock & Interval)[] = effectiveBlocks(input)
    .map(({ block: b, source, sport }) => {
      const iv = intervalOf(date, b, tz);
      const placeable = PLACEABLE_KINDS.includes(b.kind);
      const defaultNudge =
        b.kind === "focus" ||
        (b.kind === "work" && nudgeRules.workBlocks) ||
        (b.kind === "free" && nudgeRules.freeBlocks);
      return {
        id: b.id,
        kind: b.kind,
        label: b.label ?? null,
        start: b.start,
        end: b.end,
        startAt: iso(iv.s),
        endAt: iso(iv.e),
        projectIds: b.projectIds ?? [],
        nudge: placeable && b.kind !== "commute" ? (b.nudge ?? defaultNudge) : false,
        source,
        ...(sport ? { sport } : {}),
        ...iv,
      };
    })
    .sort((a, b) => a.s - b.s || a.id.localeCompare(b.id));
  const placeable = blocks.filter((b) => PLACEABLE_KINDS.includes(b.kind));
  const busy = blocks.filter((b) => !PLACEABLE_KINDS.includes(b.kind));
  const quiet = quietIntervals(input);

  // ── Задачі ──
  const live = input.tasks;
  const open = live.filter(isOpen);
  const dayStart = zonedToUtc(date, null, tz);

  const pinTime = (t: PlannerTask): { time: string; reason: PlanReason } | null => {
    if (t.planDate === date && t.planTime) return { time: t.planTime, reason: "pinned_plan_time" };
    if (t.dueLocalDate === date && t.dueLocalTime && (t.planDate === null || t.planDate === date)) {
      return { time: t.dueLocalTime, reason: "pinned_due_time" };
    }
    return null;
  };
  const estimate = (t: PlannerTask) => t.estimateMin ?? defaultEstimate;

  // Проєкти, яким блоки дня дають місце явно; порожньо — будь-який проєкт.
  const restricted = placeable.flatMap((b) => b.projectIds);
  const anyProject = placeable.some((b) => b.projectIds.length === 0);

  const classify = (t: PlannerTask): Candidate | null => {
    const reasons: PlanReason[] = [];
    let group: number;
    if (t.planDate !== null && t.planDate !== date) {
      if (t.planDate >= ref) return null; // план на інший день
      reasons.push("carried"); // план на минулий день, якого не зробили
      group = 1;
    } else if (t.planDate === date) {
      reasons.push("plan_date");
      group = 0;
    } else if (t.dueLocalDate !== null && t.dueLocalDate < ref) {
      reasons.push("overdue");
      group = 1;
    } else if (t.dueLocalDate !== null && t.dueLocalDate < date) {
      return null; // термін на день між сьогодні й датою — це план того дня
    } else if (t.dueLocalDate === date) {
      reasons.push("due_today");
      group = 2;
    } else if (t.dueLocalDate === null && t.priority === 1) {
      reasons.push("p1");
      group = 3;
    } else if (t.dueLocalDate !== null && daysBetween(date, t.dueLocalDate) <= 3) {
      reasons.push("due_soon");
      group = 4;
    } else if (
      t.priority <= 2 &&
      (t.projectId === null || anyProject || restricted.includes(t.projectId))
    ) {
      reasons.push("priority");
      group = 5;
    } else {
      return null;
    }
    if (!reasons.includes("overdue") && t.dueLocalDate !== null && t.dueLocalDate < ref) {
      reasons.push("overdue");
    }
    if (t.estimateMin === null) reasons.push("default_estimate");
    const overdue = t.dueLocalDate !== null && t.dueLocalDate < ref;
    const n = t.dueLocalDate !== null ? daysBetween(date, t.dueLocalDate) : null;
    const age = Math.max(0, Math.min(Math.floor((dayStart - t.createdAt) / DAY), 14));
    const score =
      100 * Number(t.planDate === date) +
      60 * Number(overdue || (t.planDate !== null && t.planDate < ref)) +
      40 * Number(t.dueLocalDate === date) +
      (5 - t.priority) * 10 +
      (n !== null && n > 0 && n <= 3 ? (3 - n) * 8 : 0) +
      age;
    return { task: t, group, score, reasons, minutes: estimate(t) };
  };

  const eligible = open.filter((t) => !skip.has(t.id));
  const classified = new Map<string, { c: Candidate; pin: ReturnType<typeof pinTime> }>();
  for (const t of eligible) {
    const pin = pinTime(t);
    const c = classify(t);
    if (pin) {
      const reasons = c?.reasons.filter((r) => r !== "default_estimate") ?? [];
      classified.set(t.id, {
        c: {
          task: t,
          group: -1,
          score: c?.score ?? 0,
          reasons: [
            pin.reason,
            ...reasons,
            ...(t.estimateMin === null ? ["default_estimate" as const] : []),
          ],
          minutes: estimate(t),
        },
        pin,
      });
    } else if (c) {
      classified.set(t.id, { c, pin: null });
    }
  }
  // Підзадача не планується окремо, якщо її батько вже в плані.
  for (const [id, { c, pin }] of [...classified]) {
    if (!pin && c.task.parentId && classified.has(c.task.parentId)) classified.delete(id);
  }

  // ── Закріплені ──
  const items: PlanItem[] = [];
  const pinnedIv: Interval[] = [];
  const pinned = [...classified.values()]
    .filter((x) => x.pin)
    .map(({ c, pin }) => {
      const s = zonedToUtc(date, (pin as { time: string }).time, tz);
      return { c, iv: { s, e: s + c.minutes * MIN } };
    })
    .sort((a, b) => a.iv.s - b.iv.s || a.c.task.id.localeCompare(b.c.task.id));
  for (const { c, iv } of pinned) {
    const conflicts: string[] = [];
    for (const b of blocks) {
      if ((b.kind === "sleep" || b.kind === "gym" || b.kind === "work") && overlaps(iv, b)) {
        conflicts.push(b.id);
      }
    }
    if (quiet.some((q) => overlaps(iv, q))) conflicts.push("quiet");
    for (const o of pinned) {
      if (o.c.task.id !== c.task.id && overlaps(iv, o.iv)) conflicts.push(o.c.task.id);
    }
    const block = placeable.find((b) => iv.s >= b.s && iv.s < b.e);
    pinnedIv.push({ s: iv.s - BUFFER_MIN * MIN, e: iv.e + BUFFER_MIN * MIN });
    items.push(item(c, iv, block?.id ?? null, true, conflicts, tz));
  }

  // ── Вільні відрізки блоків для задач ──
  // Минуле не заповнюється: від «зараз», округленого вгору до 5 хв.
  const from = Math.ceil(now / (5 * MIN)) * 5 * MIN;
  interface Segment extends Interval {
    blockId: string;
    cursor: number;
  }
  const segments: Segment[] = [];
  for (const b of placeable) {
    const pieces = subtract(
      [{ s: Math.max(b.s, from), e: b.e }].filter((x) => x.e > x.s),
      [...busy, ...quiet, ...pinnedIv],
    );
    for (const p of pieces) segments.push({ ...p, blockId: b.id, cursor: p.s });
  }
  segments.sort((a, b) => a.s - b.s);
  const capacityMin = Math.round(segments.reduce((n, x) => n + (x.e - x.s), 0) / MIN);

  // ── Розміщення ──
  const queue = [...classified.values()]
    .filter((x) => !x.pin)
    .map((x) => x.c)
    .sort(
      (a, b) =>
        a.group - b.group ||
        b.score - a.score ||
        a.task.sortKey.localeCompare(b.task.sortKey) ||
        a.task.id.localeCompare(b.task.id),
    );
  const overflow: PlanOverflow[] = [];
  const blockById = new Map(placeable.map((b) => [b.id, b]));
  const allows = (blockId: string, c: Candidate) => {
    const b = blockById.get(blockId);
    if (!b) return false;
    if (b.kind === "commute" && c.minutes > COMMUTE_MAX_MIN) return false;
    return (
      b.projectIds.length === 0 ||
      (c.task.projectId !== null && b.projectIds.includes(c.task.projectId))
    );
  };
  for (const c of queue) {
    const allowedBlocks = placeable.filter((b) => allows(b.id, c));
    const over = (reason: OverflowReason) =>
      overflow.push({
        taskId: c.task.id,
        title: c.task.title,
        projectId: c.task.projectId,
        minutes: c.minutes,
        reason,
        score: c.score,
        reasons: c.reasons,
      });
    if (!allowedBlocks.length) {
      over(placeable.length ? "blocked_project" : "no_capacity");
      continue;
    }
    const need = c.minutes * MIN;
    const own = segments.filter((s) => allows(s.blockId, c));
    const fit = own.find((s) => s.e - s.cursor >= need);
    if (fit) {
      const iv = { s: fit.cursor, e: fit.cursor + need };
      fit.cursor = iv.e + BUFFER_MIN * MIN;
      items.push(item(c, iv, fit.blockId, false, [], tz));
      continue;
    }
    const longest = Math.max(...allowedBlocks.map((b) => b.e - b.s));
    if (need <= longest) {
      over("no_capacity");
      continue;
    }
    // Довша за будь-який блок — сесіями не коротше MIN_PART_MIN.
    const minPart = MIN_PART_MIN * MIN;
    const parts: { seg: Segment; iv: Interval }[] = [];
    let left = need;
    for (const seg of own) {
      if (left <= 0) break;
      const avail = seg.e - seg.cursor;
      if (avail < minPart) continue;
      let take = Math.min(avail, left);
      if (left - take > 0 && left - take < minPart) take = left - minPart;
      if (take < minPart) continue;
      parts.push({ seg, iv: { s: seg.cursor, e: seg.cursor + take } });
      left -= take;
    }
    if (left > 0) {
      over("too_long");
      continue;
    }
    parts.forEach(({ seg, iv }, i) => {
      seg.cursor = iv.e + BUFFER_MIN * MIN;
      items.push({
        ...item({ ...c, minutes: Math.round((iv.e - iv.s) / MIN) }, iv, seg.blockId, false, [], tz),
        part: { n: i + 1, of: parts.length },
      });
    });
  }
  items.sort((a, b) => a.startAt.localeCompare(b.startAt) || a.taskId.localeCompare(b.taskId));

  const plannedMin = items.filter((i) => !i.pinned).reduce((n, i) => n + i.minutes, 0);
  const pinnedMin = items.filter((i) => i.pinned).reduce((n, i) => n + i.minutes, 0);
  const freeMin = Math.round(
    segments.reduce((n, s) => n + Math.max(0, s.e - Math.min(s.cursor, s.e)), 0) / MIN,
  );

  // ── Підказки (моменти-кандидати; запобіжники — у момент спрацювання, PROACTIVE рішення 11) ──
  const nudges: PlanNudge[] = [];
  let lastAt = Number.NEGATIVE_INFINITY;
  for (const b of placeable) {
    if (!b.nudge) continue;
    const first = items
      .filter((i) => i.blockId === b.id && !i.pinned)
      .sort((x, y) => x.startAt.localeCompare(y.startAt))[0];
    if (!first) continue;
    const base = Math.max(b.s, Date.parse(first.startAt));
    const moments: [PlanNudge["kind"], number][] = [
      ["block_start", base + 2 * MIN],
      // «Не почав» — після паузи між підказками, щоб друга не губилась через cooldown.
      ["not_started", base + (2 + Math.max(18, nudgeRules.cooldownMin)) * MIN],
    ];
    let inBlock = 0;
    for (const [kind, at] of moments) {
      if (inBlock >= NUDGES_PER_BLOCK) break;
      if (at < now || at >= b.e) continue;
      if (quiet.some((q) => at >= q.s && at < q.e)) continue;
      if (at - lastAt < nudgeRules.cooldownMin * MIN) continue;
      if (nudgeRules.maxPerDay !== null && nudges.length >= nudgeRules.maxPerDay) break;
      const local = wallOf(at, tz).time;
      nudges.push({
        id: `nudge:${date}:${local}`,
        at: iso(at),
        local,
        kind,
        blockId: b.id,
        blockEnd: b.endAt,
        taskId: first.taskId,
      });
      lastAt = at;
      inBlock++;
    }
  }

  const tpl = input.template;
  return {
    date,
    timeZone: tz,
    weekday: isoWeekday(date),
    templateId: tpl?.id ?? null,
    templateName: tpl?.name ?? null,
    morningAt: tpl
      ? iso(zonedToUtc(date, hhmm(minutesOf(tpl.wakeTime) + tpl.morningOffsetMin), tz))
      : null,
    blocks: blocks.map(({ s: _s, e: _e, ...b }) => b),
    quiet: quiet.map((q) => ({ startAt: iso(q.s), endAt: iso(q.e) })),
    items,
    overflow,
    done: live
      .filter(
        (t) =>
          t.status === "done" && t.completedAt !== null && localDateOf(t.completedAt, tz) === date,
      )
      .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0) || a.id.localeCompare(b.id))
      .map((t) => ({ taskId: t.id, title: t.title, completedAt: t.completedAt as number })),
    skipped: open
      .filter((t) => skip.has(t.id))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((t) => ({ taskId: t.id, title: t.title })),
    capacityMin,
    plannedMin,
    pinnedMin,
    freeMin,
    nudges,
    nudge: nudgeRules,
  };
}

function item(
  c: Candidate,
  iv: Interval,
  blockId: string | null,
  pinned: boolean,
  conflicts: string[],
  tz: string,
): PlanItem {
  return {
    taskId: c.task.id,
    title: c.task.title,
    projectId: c.task.projectId,
    blockId,
    start: wallOf(iv.s, tz).time,
    end: wallOf(iv.e, tz).time,
    startAt: iso(iv.s),
    endAt: iso(iv.e),
    minutes: Math.round((iv.e - iv.s) / MIN),
    pinned,
    status: "planned",
    score: c.score,
    reasons: c.reasons,
    conflicts,
  };
}

/** Шаблонний текст плану без LLM (немає мережі / ключа / квоти). */
export function planSummaryText(plan: DayPlan, language: "uk" | "en" = "uk"): string {
  const tasks = new Set(plan.items.map((i) => i.taskId)).size;
  const focus = plan.items.reduce((n, i) => n + i.minutes, 0);
  const h = Math.floor(focus / 60);
  const m = focus % 60;
  const over = new Set(plan.overflow.map((o) => o.taskId)).size;
  if (language === "en") {
    const dur = h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
    const parts = [`${tasks} ${tasks === 1 ? "task" : "tasks"}`, `${dur} planned`];
    if (over) parts.push(`${over} don't fit`);
    return parts.join(" · ");
  }
  const dur = h ? `${h} год${m ? ` ${m} хв` : ""}` : `${m} хв`;
  const parts = [`${tasks} ${ukPlural(tasks, "задача", "задачі", "задач")}`, `${dur} заплановано`];
  if (over) parts.push(`${over} не ${over === 1 ? "вміщається" : "вміщаються"}`);
  return parts.join(" · ");
}

function ukPlural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few;
  return many;
}
