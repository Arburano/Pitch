import { describe, expect, it } from "vitest";
import {
  type DayBlock,
  type DayTemplateView,
  DEFAULT_NUDGE,
  DEFAULT_TEMPLATES,
  validateBlocks,
} from "./dayTemplate";
import { WorkspaceError } from "./errors";
import { type PlanDayInput, type PlannerTask, planDay, planSummaryText } from "./planner";

const TZ = "Europe/Kyiv";
const MON = "2026-12-21"; // понеділок
const TUE = "2026-12-22";
const SAT = "2026-12-26";
/** Київ узимку — UTC+2. */
const kyiv = (date: string, time: string) => Date.parse(`${date}T${time}:00+02:00`);

const tpl = (key: "weekdays" | "weekend"): DayTemplateView => {
  const d = DEFAULT_TEMPLATES.find((t) => t.key === key);
  if (!d) throw new Error(key);
  return { ...d, id: `tpl-${key}`, updatedAt: 0 };
};

const custom = (blocks: DayBlock[], extra: Partial<DayTemplateView> = {}): DayTemplateView => ({
  id: "tpl-custom",
  name: "Custom",
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  wakeTime: "08:00",
  sleepTime: "23:30",
  morningOffsetMin: 10,
  blocks,
  quiet: { start: "23:30", end: "08:00" },
  nudge: { ...DEFAULT_NUDGE },
  sortKey: "",
  updatedAt: 0,
  ...extra,
});

let seq = 0;
const task = (over: Partial<PlannerTask> = {}): PlannerTask => {
  seq++;
  return {
    id: over.id ?? `t${String(seq).padStart(3, "0")}`,
    title: over.title ?? `Task ${seq}`,
    projectId: null,
    parentId: null,
    status: "todo",
    priority: 4,
    dueLocalDate: null,
    dueLocalTime: null,
    estimateMin: 30,
    planDate: null,
    planTime: null,
    sortKey: "",
    createdAt: kyiv("2026-12-20", "10:00"),
    completedAt: null,
    ...over,
  };
};

const input = (over: Partial<PlanDayInput> = {}): PlanDayInput => ({
  date: MON,
  timeZone: TZ,
  now: kyiv(MON, "08:10"),
  template: tpl("weekdays"),
  tasks: [],
  ...over,
});

const ids = (xs: { taskId: string }[]) => xs.map((x) => x.taskId);

describe("default templates", () => {
  it("are valid; gym only Mon/Wed/Fri, study block on Tue/Thu, weekend has no work", () => {
    for (const t of DEFAULT_TEMPLATES)
      expect(() => validateBlocks(t.blocks, t.weekdays)).not.toThrow();
    const mon = planDay(input());
    const tue = planDay(input({ date: TUE }));
    expect(mon.blocks.map((b) => b.id)).toContain("wd-gym");
    expect(mon.blocks.map((b) => b.id)).not.toContain("wd-free-nogym");
    expect(tue.blocks.map((b) => b.id)).toContain("wd-free-nogym");
    expect(tue.blocks.map((b) => b.id)).not.toContain("wd-gym");
    const sat = planDay(input({ date: SAT, template: tpl("weekend") }));
    expect(sat.blocks.some((b) => b.kind === "work")).toBe(false);
    expect(mon.morningAt).toBe(new Date(kyiv(MON, "08:10")).toISOString());
    expect(mon.nudge).toMatchObject({ cooldownMin: 20, maxPerDay: null, workBlocks: true });
  });

  it("validateBlocks rejects overlaps on the same weekday and non-sleep blocks over midnight", () => {
    const a: DayBlock = { id: "a", kind: "focus", start: "10:00", end: "11:00" };
    expect(() => validateBlocks([a, { ...a, id: "b", start: "10:30", end: "12:00" }], [1])).toThrow(
      WorkspaceError,
    );
    // Різні дні — можна той самий час.
    expect(() =>
      validateBlocks(
        [
          { ...a, days: [1] },
          { ...a, id: "b", days: [2] },
        ],
        [1, 2],
      ),
    ).not.toThrow();
    expect(() => validateBlocks([{ ...a, start: "23:00", end: "01:00" }], [1])).toThrow(
      /Only sleep/,
    );
    expect(() =>
      validateBlocks(
        [
          { id: "s", kind: "sleep", start: "23:00", end: "07:00" },
          { id: "m", kind: "custom", start: "06:30", end: "07:30" },
        ],
        [1],
      ),
    ).toThrow(/overlap/);
    expect(() => validateBlocks([a, { ...a }], [1])).toThrow(/Duplicate/);
  });
});

describe("planDay: candidates and order", () => {
  it("orders groups: plan date → overdue → due today → P1 → due soon → P2; skips P3/P4 undated", () => {
    const p2 = task({ id: "p2", priority: 2 });
    const soon = task({ id: "soon", dueLocalDate: "2026-12-23" });
    const p1 = task({ id: "p1", priority: 1 });
    const today = task({ id: "today", dueLocalDate: MON });
    const overdue = task({ id: "overdue", dueLocalDate: "2026-12-18" });
    const planned = task({ id: "planned", planDate: MON });
    const p4 = task({ id: "p4" });
    const far = task({ id: "far", dueLocalDate: "2027-01-10" });
    const plan = planDay(input({ tasks: [p2, soon, p1, today, overdue, planned, p4, far] }));
    expect(ids(plan.items)).toEqual(["planned", "overdue", "today", "p1", "soon", "p2"]);
    expect(plan.items[0]).toMatchObject({ start: "09:00", end: "09:30", blockId: "wd-work-1" });
    expect(plan.items[1]).toMatchObject({ start: "09:35", end: "10:05" }); // 5 хв буфера
    expect(plan.items.find((i) => i.taskId === "overdue")?.reasons).toContain("overdue");
    expect(plan.items.find((i) => i.taskId === "soon")?.reasons).toEqual(["due_soon"]);
    expect(plan.overflow).toEqual([]);
  });

  it("scores within a group: priority, then due proximity, age; ties by sortKey then id", () => {
    const base = { planDate: MON };
    const a = task({ id: "a", ...base, priority: 3 });
    const b = task({ id: "b", ...base, priority: 1 });
    const c = task({ id: "c", ...base, priority: 3, createdAt: kyiv("2026-12-01", "10:00") });
    const d = task({ id: "d", ...base, priority: 3, sortKey: "a" });
    const e = task({ id: "e", ...base, priority: 3, sortKey: "a" });
    const plan = planDay(input({ tasks: [e, d, c, b, a] }));
    // b: 100+40, c: 100+20+14 (вік до 14), решта 100+20+1 → за sortKey ("" < "a"), потім id.
    expect(ids(plan.items)).toEqual(["b", "c", "a", "d", "e"]);
    expect(plan.items[0]?.score).toBe(140);
    expect(plan.items[1]?.score).toBe(134);
  });

  it("excludes skipped tasks, tasks planned for another day, closed tasks and subtasks of planned parents", () => {
    const parent = task({ id: "parent", dueLocalDate: MON });
    const child = task({ id: "child", dueLocalDate: MON, parentId: "parent" });
    const orphan = task({ id: "orphan", dueLocalDate: MON, parentId: "not-planned" });
    const skipped = task({ id: "skipped", dueLocalDate: MON });
    const other = task({ id: "other", dueLocalDate: MON, planDate: "2026-12-24" });
    const done = task({
      id: "done",
      dueLocalDate: MON,
      status: "done",
      completedAt: kyiv(MON, "08:05"),
    });
    const cancelled = task({ id: "cancelled", dueLocalDate: MON, status: "cancelled" });
    const plan = planDay(
      input({ tasks: [parent, child, orphan, skipped, other, done, cancelled], skip: ["skipped"] }),
    );
    expect(ids(plan.items).sort()).toEqual(["orphan", "parent"]);
    expect(plan.skipped).toEqual([{ taskId: "skipped", title: skipped.title }]);
    expect(plan.done).toEqual([
      { taskId: "done", title: done.title, completedAt: done.completedAt },
    ]);
  });

  it("carries a plan date from a past day as overdue; a future day leaves today's tasks to today", () => {
    const carried = task({ id: "carried", planDate: "2026-12-19" });
    const dueToday = task({ id: "due-today", dueLocalDate: MON });
    const dueTue = task({ id: "due-tue", dueLocalDate: TUE });
    const overdue = task({ id: "overdue", dueLocalDate: "2026-12-10" });
    const today = planDay(input({ tasks: [carried, dueToday, dueTue, overdue] }));
    expect(ids(today.items)).toEqual(["carried", "overdue", "due-today", "due-tue"]);
    expect(today.items[0]?.reasons).toContain("carried");
    const tomorrow = planDay(input({ date: TUE, tasks: [carried, dueToday, dueTue, overdue] }));
    expect(ids(tomorrow.items)).toEqual(["carried", "overdue", "due-tue"]);
  });

  it("repeat tasks: the open (overdue) instance is planned once, the done one is listed as done", () => {
    const doneInstance = task({
      id: "r1",
      title: "Daily",
      dueLocalDate: "2026-12-20",
      status: "done",
      completedAt: kyiv(MON, "08:00"),
    });
    const next = task({ id: "r2", title: "Daily", dueLocalDate: MON });
    const stale = task({ id: "w1", title: "Weekly", dueLocalDate: "2026-12-14" });
    const plan = planDay(input({ tasks: [doneInstance, next, stale] }));
    expect(ids(plan.items)).toEqual(["w1", "r2"]);
    expect(ids(plan.done)).toEqual(["r1"]);
  });

  it("missing estimate → 30 min with reason default_estimate; custom default respected", () => {
    const t = task({ id: "x", planDate: MON, estimateMin: null });
    const plan = planDay(input({ tasks: [t] }));
    expect(plan.items[0]).toMatchObject({ minutes: 30, start: "09:00", end: "09:30" });
    expect(plan.items[0]?.reasons).toEqual(["plan_date", "default_estimate"]);
    expect(planDay(input({ tasks: [t], defaultEstimateMin: 45 })).items[0]?.end).toBe("09:45");
  });
});

describe("planDay: placement", () => {
  it("does not fill the past: starts at now rounded up to 5 min, skips finished blocks", () => {
    const t = task({ planDate: MON });
    expect(planDay(input({ tasks: [t], now: kyiv(MON, "09:07") })).items[0]?.start).toBe("09:10");
    const late = planDay(input({ tasks: [t], now: kyiv(MON, "13:10") }));
    expect(late.items[0]).toMatchObject({ start: "13:45", blockId: "wd-work-2" });
    // Минулий день: місця немає.
    const past = planDay(input({ date: "2026-12-18", tasks: [task({ planDate: "2026-12-18" })] }));
    expect(past.items).toEqual([]);
    expect(past.overflow.map((o) => o.reason)).toEqual(["no_capacity"]);
  });

  it("respects block projectIds: blocked_project when no block allows the project", () => {
    const blocks: DayBlock[] = [
      { id: "eng", kind: "focus", start: "10:00", end: "11:00", projectIds: ["english"] },
      { id: "code", kind: "work", start: "11:00", end: "12:00", projectIds: ["code"] },
    ];
    const t1 = task({ id: "e1", projectId: "english", planDate: MON });
    const t2 = task({ id: "c1", projectId: "code", planDate: MON });
    const t3 = task({ id: "inbox", planDate: MON });
    const plan = planDay(input({ template: custom(blocks), tasks: [t1, t2, t3] }));
    expect(plan.items.map((i) => [i.taskId, i.blockId])).toEqual([
      ["e1", "eng"],
      ["c1", "code"],
    ]);
    expect(plan.overflow.map((o) => [o.taskId, o.reason])).toEqual([["inbox", "blocked_project"]]);
  });

  it("commute takes only short tasks (≤ 15 min)", () => {
    const blocks: DayBlock[] = [{ id: "bus", kind: "commute", start: "09:00", end: "09:40" }];
    const short = task({ id: "short", planDate: MON, estimateMin: 15 });
    const long = task({ id: "long", planDate: MON, estimateMin: 20 });
    const plan = planDay(input({ template: custom(blocks), tasks: [short, long] }));
    expect(ids(plan.items)).toEqual(["short"]);
    expect(plan.overflow.map((o) => o.reason)).toEqual(["blocked_project"]);
  });

  it("overflow no_capacity when blocks are full; capacity / planned / free minutes add up", () => {
    const blocks: DayBlock[] = [{ id: "f", kind: "focus", start: "18:00", end: "19:00" }];
    const tasks = [1, 2, 3].map((n) => task({ id: `t${n}`, planDate: MON, estimateMin: 25 }));
    const plan = planDay(input({ template: custom(blocks), tasks }));
    expect(ids(plan.items)).toEqual(["t1", "t2"]);
    expect(plan.items.map((i) => `${i.start}-${i.end}`)).toEqual(["18:00-18:25", "18:30-18:55"]);
    expect(plan.overflow.map((o) => [o.taskId, o.reason])).toEqual([["t3", "no_capacity"]]);
    expect([plan.capacityMin, plan.plannedMin, plan.freeMin]).toEqual([60, 50, 0]);
  });

  it("splits a task longer than any block into sessions of ≥ 25 min; too_long when it can't", () => {
    const blocks: DayBlock[] = [
      { id: "a", kind: "focus", start: "09:00", end: "10:00" },
      { id: "b", kind: "focus", start: "11:00", end: "12:00" },
      { id: "c", kind: "free", start: "14:00", end: "14:20" },
    ];
    const big = task({ id: "big", planDate: MON, estimateMin: 100 });
    const plan = planDay(input({ template: custom(blocks), tasks: [big] }));
    expect(plan.items.map((i) => [i.blockId, i.minutes, i.part])).toEqual([
      ["a", 60, { n: 1, of: 2 }],
      ["b", 40, { n: 2, of: 2 }],
    ]);
    const huge = task({ id: "huge", planDate: MON, estimateMin: 200 });
    const p2 = planDay(input({ template: custom(blocks), tasks: [huge] }));
    expect(p2.items).toEqual([]);
    expect(p2.overflow.map((o) => o.reason)).toEqual(["too_long"]);
    // Останній шматок не коротший за 25 хв: 70 = 45 + 25, а не 60 + 10.
    const odd = task({ id: "odd", planDate: MON, estimateMin: 70 });
    const p3 = planDay(input({ template: custom(blocks.slice(0, 2)), tasks: [odd] }));
    expect(p3.items.map((i) => i.minutes)).toEqual([45, 25]);
  });
});

describe("planDay: pinned", () => {
  it("pins plan_time and due time; other tasks flow around them with a buffer", () => {
    const blocks: DayBlock[] = [{ id: "f", kind: "focus", start: "09:00", end: "11:00" }];
    const meeting = task({ id: "meet", dueLocalDate: MON, dueLocalTime: "09:30", estimateMin: 30 });
    const fixed = task({ id: "fixed", planDate: MON, planTime: "10:30", estimateMin: 15 });
    const a = task({ id: "a", planDate: MON, estimateMin: 20 });
    const b = task({ id: "b", planDate: MON, estimateMin: 20 });
    const plan = planDay(input({ template: custom(blocks), tasks: [a, b, meeting, fixed] }));
    expect(plan.items.map((i) => [i.taskId, i.start, i.end, i.pinned])).toEqual([
      ["a", "09:00", "09:20", false],
      ["meet", "09:30", "10:00", true],
      ["b", "10:05", "10:25", false],
      ["fixed", "10:30", "10:45", true],
    ]);
    expect(plan.items[1]?.reasons[0]).toBe("pinned_due_time");
    expect(plan.items[3]?.reasons[0]).toBe("pinned_plan_time");
    expect(plan.pinnedMin).toBe(45);
    // Закріплене в минулому лишається (воля користувача), але не займає майбутнього.
    const later = planDay(
      input({ template: custom(blocks), tasks: [meeting], now: kyiv(MON, "10:00") }),
    );
    expect(later.items.map((i) => i.taskId)).toEqual(["meet"]);
  });

  it("a plan for another day wins over a due time today", () => {
    const t = task({ id: "m", dueLocalDate: MON, dueLocalTime: "15:00", planDate: TUE });
    expect(planDay(input({ tasks: [t] })).items).toEqual([]);
    const tue = planDay(input({ date: TUE, tasks: [t] }));
    expect(tue.items.map((i) => [i.taskId, i.pinned])).toEqual([["m", false]]);
  });

  it("flags conflicts with sleep / gym / work, quiet hours and other pinned tasks", () => {
    const gym = task({ id: "gym", planDate: MON, planTime: "19:00", estimateMin: 30 });
    const night = task({ id: "night", planDate: MON, planTime: "23:45", estimateMin: 30 });
    const w1 = task({ id: "w1", planDate: MON, planTime: "10:00", estimateMin: 60 });
    const w2 = task({ id: "w2", planDate: MON, planTime: "10:30", estimateMin: 30 });
    const plan = planDay(input({ tasks: [gym, night, w1, w2] }));
    const c = Object.fromEntries(plan.items.map((i) => [i.taskId, i.conflicts]));
    expect(c.gym).toEqual(["wd-gym"]);
    expect(c.night).toEqual(["wd-sleep", "quiet"]);
    expect(c.w1).toEqual(["wd-work-1", "w2"]);
    expect(c.w2).toEqual(["wd-work-1", "w1"]);
  });
});

describe("planDay: time zones and DST", () => {
  const night: DayBlock[] = [{ id: "n", kind: "free", start: "02:00", end: "05:00" }];
  const noQuiet = { quiet: { start: "00:00", end: "00:01" } };

  it("spring forward (Kyiv 2027-03-28): 02:00–05:00 holds 120 minutes", () => {
    const date = "2027-03-28";
    const tasks = [1, 2, 3, 4].map((n) => task({ id: `d${n}`, planDate: date, estimateMin: 25 }));
    const plan = planDay({
      date,
      timeZone: TZ,
      now: Date.parse("2027-03-27T12:00:00Z"),
      template: custom(night, noQuiet),
      tasks,
    });
    expect(plan.capacityMin).toBe(120);
    expect(plan.items.map((i) => i.start)).toEqual(
      ["02:00", "02:30", "04:00", "04:30"].slice(0, 4),
    );
    expect(plan.items.map((i) => i.startAt)).toEqual([
      "2027-03-28T00:00:00.000Z",
      "2027-03-28T00:30:00.000Z",
      "2027-03-28T01:00:00.000Z",
      "2027-03-28T01:30:00.000Z",
    ]);
  });

  it("fall back (Kyiv 2027-10-31): 02:00–05:00 holds 240 minutes", () => {
    const date = "2027-10-31";
    const plan = planDay({
      date,
      timeZone: TZ,
      now: Date.parse("2027-10-30T12:00:00Z"),
      template: custom(night, noQuiet),
      tasks: [],
    });
    expect(plan.capacityMin).toBe(240);
  });

  it("same local plan in another time zone; `now` is compared in the plan's zone", () => {
    const t = task({ id: "x", planDate: MON });
    const ny = planDay(
      input({ timeZone: "America/New_York", now: Date.parse("2026-12-21T13:00:00Z"), tasks: [t] }),
    );
    // 13:00Z = 08:00 у Нью-Йорку → перший робочий блок о 09:00 місцевого.
    expect(ny.items[0]).toMatchObject({ start: "09:00", startAt: "2026-12-21T14:00:00.000Z" });
    // У Києві о 13:00Z уже 15:00 → другий робочий блок.
    const kv = planDay(input({ now: Date.parse("2026-12-21T13:00:00Z"), tasks: [t] }));
    expect(kv.items[0]?.start).toBe("15:00");
  });
});

describe("planDay: quiet hours, nudges, sport, day blocks", () => {
  it("does not place tasks into quiet hours", () => {
    const blocks: DayBlock[] = [{ id: "late", kind: "free", start: "22:00", end: "23:59" }];
    const tpl1 = custom(blocks, { quiet: { start: "23:00", end: "07:00" } });
    const tasks = [1, 2, 3].map((n) => task({ id: `q${n}`, planDate: MON, estimateMin: 25 }));
    const plan = planDay(input({ template: tpl1, tasks }));
    expect(plan.capacityMin).toBe(60);
    expect(ids(plan.items)).toEqual(["q1", "q2"]);
    expect(plan.quiet).toEqual([
      { startAt: "2026-12-20T21:00:00.000Z", endAt: "2026-12-21T05:00:00.000Z" },
      { startAt: "2026-12-21T21:00:00.000Z", endAt: "2026-12-22T05:00:00.000Z" },
    ]);
  });

  it("nudges: block start +2 and +22 min (after the cooldown) in focus/work blocks, not in free blocks", () => {
    const tasks = [task({ id: "a", planDate: MON }), task({ id: "b", priority: 2 })];
    const plan = planDay(input({ tasks }));
    // Обидві задачі стають у перший робочий блок → дві підказки там.
    expect(plan.nudges.map((n) => [n.local, n.kind, n.blockId, n.taskId])).toEqual([
      ["09:02", "block_start", "wd-work-1", "a"],
      ["09:22", "not_started", "wd-work-1", "a"],
    ]);
    expect(plan.nudges[0]?.id).toBe(`nudge:${MON}:09:02`);
    // Вільні блоки — без підказок (freeBlocks: false).
    const sat = planDay(
      input({ date: SAT, template: tpl("weekend"), tasks: [task({ planDate: SAT })] }),
    );
    expect(sat.items).toHaveLength(1);
    expect(sat.nudges).toEqual([]);
  });

  it("nudges respect cooldown, maxPerDay and skip the past", () => {
    const blocks: DayBlock[] = [
      { id: "f1", kind: "focus", start: "10:00", end: "10:30" },
      { id: "f2", kind: "focus", start: "10:35", end: "11:30" },
      { id: "f3", kind: "focus", start: "12:00", end: "13:00" },
    ];
    const tasks = [1, 2, 3].map((n) => task({ id: `n${n}`, planDate: MON, estimateMin: 25 }));
    const plan = planDay(input({ template: custom(blocks), tasks }));
    // f1: 10:02, 10:22; f2: 10:37 — лише 15 хв після попередньої (пропущено), 10:57; f3 порожній.
    expect(plan.nudges.map((n) => n.local)).toEqual(["10:02", "10:22", "10:57"]);
    const capped = planDay(
      input({ template: custom(blocks, { nudge: { ...DEFAULT_NUDGE, maxPerDay: 2 } }), tasks }),
    );
    expect(capped.nudges.map((n) => n.local)).toEqual(["10:02", "10:22"]);
    // О 10:40: f1 минув, f2 — від «зараз», n2/n3 ідуть у f3.
    const late = planDay(input({ template: custom(blocks), tasks, now: kyiv(MON, "10:40") }));
    expect(late.nudges.map((n) => n.local)).toEqual(["10:42", "11:02", "12:02", "12:22"]);
    const longCooldown = planDay(
      input({ template: custom(blocks, { nudge: { ...DEFAULT_NUDGE, cooldownMin: 60 } }), tasks }),
    );
    expect(longCooldown.nudges.map((n) => n.local)).toEqual(["10:02"]);
  });

  it("Sport day replaces template gym blocks; rest day removes them", () => {
    const tue = planDay(input({ date: TUE, sport: { minutes: 60, label: "Ноги · Sport" } }));
    const gym = tue.blocks.find((b) => b.kind === "gym");
    expect(gym).toMatchObject({ id: "sport-gym", start: "18:45", end: "19:45", source: "sport" });
    const rest = planDay(input({ sport: { rest: true } }));
    expect(rest.blocks.some((b) => b.kind === "gym")).toBe(false);
    const at = planDay(input({ sport: { start: "07:00" } }));
    expect(at.blocks.find((b) => b.kind === "gym")).toMatchObject({ start: "07:00", end: "08:15" });
  });

  it("day blocks override the template (days filter ignored)", () => {
    const blocks: DayBlock[] = [{ id: "only", kind: "focus", start: "16:00", end: "17:00" }];
    const plan = planDay(input({ blocks, tasks: [task({ planDate: MON })] }));
    expect(plan.blocks.map((b) => [b.id, b.source])).toEqual([["only", "day"]]);
    expect(plan.items[0]?.start).toBe("16:00");
    expect(plan.templateId).toBe("tpl-weekdays");
  });

  it("no template: no blocks, everything overflows with no_capacity", () => {
    const plan = planDay(input({ template: null, tasks: [task({ planDate: MON })] }));
    expect(plan.blocks).toEqual([]);
    expect(plan.morningAt).toBeNull();
    expect(plan.overflow.map((o) => o.reason)).toEqual(["no_capacity"]);
  });
});

describe("determinism and summary", () => {
  it("same data in any order gives the same plan", () => {
    const tasks = [
      task({ id: "a", planDate: MON }),
      task({ id: "b", priority: 1 }),
      task({ id: "c", dueLocalDate: MON, dueLocalTime: "15:00" }),
      task({ id: "d", dueLocalDate: "2026-12-23", estimateMin: 90 }),
    ];
    const one = planDay(input({ tasks }));
    const two = planDay(input({ tasks: [...tasks].reverse() }));
    expect(two).toEqual(one);
  });

  it("template summary text in uk and en", () => {
    const blocks: DayBlock[] = [{ id: "f", kind: "focus", start: "18:00", end: "19:30" }];
    const tasks = [1, 2, 3].map((n) => task({ id: `s${n}`, planDate: MON, estimateMin: 40 }));
    const plan = planDay(input({ template: custom(blocks), tasks }));
    expect(planSummaryText(plan)).toBe("2 задачі · 1 год 20 хв заплановано · 1 не вміщається");
    expect(planSummaryText(plan, "en")).toBe("2 tasks · 1 h 20 min planned · 1 don't fit");
  });
});
