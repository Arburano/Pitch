import {
  type DayPlanResult,
  type DayTemplateView,
  type PlannerTask,
  planDay,
} from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import type { TFunction } from "../i18n";
import { uk } from "../i18n/uk";
import type { DayNote, ReminderNote } from "../platform/notify";
import { EMPTY_LOG, tickDay } from "./shadeDay";
import {
  buildDayNote,
  readSentDay,
  SHADE_DAYS,
  SHADE_KEY,
  shadeDates,
  withoutSlotReminders,
  writeSentDay,
} from "./shadePlan";

const t: TFunction = (key, params) =>
  uk[key].replace(/\{(\w+)\}/g, (_, n: string) => String(params?.[n] ?? `{${n}}`));
const TZ = "Europe/Kyiv";
const D = "2026-12-21";
const at = (hhmm: string, date = D) => Date.parse(`${date}T${hhmm}:00+02:00`);
const MIN = 60_000;

const task = (id: string, over: Partial<PlannerTask> = {}): PlannerTask => ({
  id,
  title: `Task ${id}`,
  projectId: null,
  parentId: null,
  status: "todo",
  priority: 4,
  dueLocalDate: D,
  dueLocalTime: null,
  estimateMin: 30,
  planDate: null,
  planTime: null,
  sortKey: id,
  createdAt: at("00:00") - 86_400_000,
  completedAt: null,
  ...over,
});

const template = {
  id: "tpl",
  name: "Будні",
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  wakeTime: "08:00",
  sleepTime: "23:30",
  morningOffsetMin: 10,
  blocks: [
    { id: "f1", kind: "focus", start: "09:00", end: "12:00" },
    { id: "fr", kind: "free", start: "20:00", end: "22:00" },
  ],
  quiet: { start: "23:30", end: "08:00" },
  nudge: { cooldownMin: 20, maxPerDay: null, freeBlocks: false, workBlocks: true, checkIns: true },
} as unknown as DayTemplateView;

const plan = (
  tasks: PlannerTask[],
  now: number,
  over: { date?: string; tpl?: DayTemplateView | null; status?: "draft" | "accepted" } = {},
): DayPlanResult => ({
  ...planDay({
    date: over.date ?? D,
    timeZone: TZ,
    now,
    template: over.tpl === undefined ? template : over.tpl,
    tasks,
  }),
  status: over.status ?? "draft",
  acceptedAt: null,
  summary: null,
  summaryModel: null,
  customBlocks: false,
});

const build = (
  tasks: PlannerTask[],
  now: number,
  over: {
    plans?: DayPlanResult[];
    prev?: DayNote | null;
    focus?: boolean;
    show?: Partial<{ task: boolean; morning: boolean; nudges: boolean }>;
    tpl?: DayTemplateView | null;
  } = {},
) =>
  buildDayNote({
    plans: over.plans ?? [
      plan(tasks, now, { ...("tpl" in over ? { tpl: over.tpl ?? null } : {}) }),
    ],
    tasks,
    projects: [{ id: "home", name: "Дім" }],
    now,
    t,
    locale: "uk",
    show: { task: true, morning: true, nudges: true, ...over.show },
    prev: over.prev ?? null,
    focus: over.focus ?? false,
  });

describe("slots from the day plan", () => {
  it("owner's time is exact, the planner's is ≈; the second line has end, project, priority", () => {
    const day = build(
      [
        task("net", { dueLocalTime: "18:45", projectId: "home", priority: 1 }),
        task("pin", { planDate: D, planTime: "10:00", estimateMin: null }),
        task("auto"),
      ],
      at("07:00"),
    );
    expect(day?.slots.map((s) => [s.taskId, s.time, s.text])).toEqual([
      ["auto", "≈09:00", "до ≈09:30"],
      ["pin", "10:00", "до ≈10:30"],
      ["net", "18:45", "до 19:15 · Дім · P1"],
    ]);
    expect(day?.slots[0]).toMatchObject({
      start: at("09:00"),
      from: at("08:10"),
      until: at("00:00", "2026-12-22"),
      nudgeUntil: at("09:30"),
    });
    // Поза блоками з підказками — без підказок.
    expect(day?.slots[2]?.nudgeUntil).toBeNull();
    expect(day?.nudgeGapMs).toBe(20 * MIN);
  });

  it("no nudges in free blocks (the planner emits none there)", () => {
    const day = build([task("a", { estimateMin: 60 })], at("12:30"));
    expect(day?.slots[0]).toMatchObject({ time: "≈20:00", nudgeUntil: null });
  });

  it("without a template: today's tasks in order, only real times", () => {
    const day = build(
      [
        task("late", { dueLocalDate: "2026-12-19" }),
        task("a", { projectId: "home", priority: 2 }),
        task("t", { dueLocalTime: "18:45" }),
        task("someday", { dueLocalDate: null, priority: 1 }),
      ],
      at("10:00"),
      { tpl: null },
    );
    expect(day?.slots.map((s) => [s.taskId, s.time, s.text])).toEqual([
      ["t", "18:45", "до 19:15"],
      ["late", null, "Прострочено"],
      ["a", null, "Сьогодні · Дім · P2"],
    ]);
    expect(day?.mornings).toEqual([]);
  });

  it("carries what is done today, until the end of the day", () => {
    const now = at("09:00");
    const day = buildDayNote({
      plans: [plan([task("a")], now)],
      tasks: [],
      projects: [],
      now,
      t,
      locale: "uk",
      show: { task: true, morning: true, nudges: true },
      done: [{ id: "z", title: "Done z" }],
    });
    expect(day?.done).toEqual([{ taskId: "z", name: "Done z", until: at("00:00", "2026-12-22") }]);
  });

  it("plans at least three days ahead", () => {
    const dates = shadeDates(at("23:30"), TZ);
    expect(SHADE_DAYS).toBeGreaterThanOrEqual(4);
    expect(dates).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
    const now = at("07:00");
    const tasks = dates.map((d, i) => task(`d${i}`, { dueLocalDate: d, dueLocalTime: "10:00" }));
    const day = build(tasks, now, { plans: dates.map((date) => plan(tasks, now, { date })) });
    for (const [i, d] of dates.entries()) {
      const r = tickDay({ day, log: EMPTY_LOG, timer: null }, at("10:00", d), false, {
        taskNext: "",
        taskNotStarted: "",
      });
      expect(r.task).toMatchObject({ taskId: `d${i}`, alert: true });
    }
    expect(day?.mornings.map((m) => m.date)).toEqual(dates);
  });
});

describe("morning plan", () => {
  it("is one short text with the count and the first task", () => {
    const five = Array.from({ length: 5 }, (_, i) => task(`t${i}`));
    const m = build(five, at("07:00"))?.mornings[0];
    expect(m).toEqual({
      date: D,
      at: at("08:10"),
      title: "План на день: 5 задач",
      text: "Перша — ≈09:00 · Task t0",
    });
    expect(build([task("a")], at("07:00"))?.mornings[0]?.title).toBe("План на день: 1 задача");
    expect(build(five.slice(0, 2), at("07:00"))?.mornings[0]?.title).toBe("План на день: 2 задачі");
  });

  it("is absent when passed, accepted, empty or switched off", () => {
    const now = at("07:00");
    expect(build([task("a")], at("08:30"))?.mornings).toEqual([]);
    expect(build([], now)?.mornings).toEqual([]);
    expect(build([task("a")], now, { show: { morning: false } })?.mornings).toEqual([]);
    const accepted = [plan([task("a")], now, { status: "accepted" })];
    expect(build([task("a")], now, { plans: accepted })?.mornings).toEqual([]);
  });
});

describe("toggles", () => {
  it("everything off — no schedule; nudges only together with the current task", () => {
    const now = at("07:00");
    expect(build([task("a")], now, { show: { task: false, morning: false } })).toBeNull();
    // Вікно з планом потребує розкладу й без сповіщень (W8k).
    const silent = build([task("a")], now, { show: { task: false, morning: false }, focus: true });
    expect(silent).toMatchObject({ tasks: false, nudgeGapMs: 0, mornings: [] });
    expect(silent?.slots).toHaveLength(1);
    expect(silent?.until).toBe(at("00:00") + 86_400_000);
    expect(build([task("a")], now, { show: { nudges: false } })?.nudgeGapMs).toBe(0);
    expect(build([task("a")], now, { show: { task: false } })).toMatchObject({
      tasks: false,
      nudgeGapMs: 0,
    });
  });
});

describe("a started task is not started again by every recalculation", () => {
  const tasks = [task("a", { estimateMin: 60 }), task("b")];
  const first = build(tasks, at("08:30"));

  it("keeps the slot that has begun while the planner still puts it first", () => {
    const again = build(tasks, at("09:12"), { prev: first });
    expect(again?.slots[0]).toMatchObject({
      taskId: "a",
      time: "≈09:00",
      start: at("09:00"),
      text: "до ≈10:00",
    });
    // Без попереднього розкладу планувальник поставив би її від «зараз».
    expect(build(tasks, at("09:12"))?.slots[0]?.time).toBe("≈09:15");
    // Після планового кінця — новий кінець, той самий початок.
    const alone = tasks.slice(0, 1);
    const over = build(alone, at("10:20"), { prev: build(alone, at("08:30")) });
    expect(over?.slots[0]).toMatchObject({ time: "≈09:00", text: "до ≈11:20" });
  });

  it("does not ring twice for it", () => {
    const labels = { taskNext: "", taskNotStarted: "" };
    const r = tickDay({ day: first, log: EMPTY_LOG, timer: null }, at("09:00"), false, labels);
    expect(r.task?.alert).toBe(true);
    const again = build(tasks, at("09:12"), { prev: first });
    const r2 = tickDay({ day: again, log: r.log, timer: null }, at("09:15"), false, labels);
    expect(r2.task).toMatchObject({ taskId: "a", alert: false });
  });

  it("follows the plan once the next task has begun: the planner may offer the ignored one again", () => {
    // «b» о ≈10:05 уже йде; план у застосунку знову починається з «a» — шторка каже те саме.
    const day = build(tasks, at("10:20"), { prev: first });
    expect(day?.slots.map((s) => [s.taskId, s.time])).toEqual([
      ["a", "≈10:20"],
      ["b", "≈11:25"],
    ]);
  });

  it("lets go of a task that is done, moved or replanned for much later", () => {
    const rest = [task("b")];
    expect(build(rest, at("09:12"), { prev: first })?.slots.map((s) => s.taskId)).toEqual(["b"]);
    // Після кінця блоку планувальник ставить її у вечірній — це новий початок.
    const evening = build([task("a", { estimateMin: 60 })], at("12:10"), { prev: first });
    expect(evening?.slots[0]?.time).toBe("≈20:00");
  });

  it("keeps it when there is no room left today, drops it on the next day", () => {
    const one = [task("a", { estimateMin: 60 })];
    const evening = build(one, at("19:00"));
    const late = build(one, at("21:50"), { prev: evening });
    expect(late?.slots.map((s) => [s.taskId, s.time])).toEqual([["a", "≈20:00"]]);
    const next = build(one, at("07:00", "2026-12-22"), {
      prev: evening,
      plans: [plan(one, at("07:00", "2026-12-22"), { date: "2026-12-22" })],
    });
    expect(next?.slots[0]?.time).toBe("≈09:00");
  });

  it("a later owner's time that has come wins", () => {
    const withPin = [...tasks, task("p", { dueLocalTime: "09:30" })];
    const day = build(withPin, at("09:40"), { prev: first });
    const r = tickDay({ day, log: EMPTY_LOG, timer: null }, at("09:40"), false, {
      taskNext: "",
      taskNotStarted: "",
    });
    expect(r.task?.taskId).toBe("p");
  });
});

describe("reminders next to the task notification", () => {
  const rem = (taskId: string, hhmm: string): ReminderNote => ({
    id: `${taskId}:${at(hhmm)}`,
    taskId,
    at: at(hhmm),
    title: "",
    text: "",
  });

  it("drops only the one that would ring at the same minute about the same task", () => {
    const day = build(
      [task("a", { dueLocalTime: "18:45" }), task("b", { dueLocalTime: "18:45" })],
      at("07:00"),
    );
    const list = [rem("a", "18:15"), rem("a", "18:45"), rem("b", "18:45")];
    // «b» о тій самій хвилині не поточна — її нагадування лишається.
    expect(withoutSlotReminders(list, day)).toEqual([list[0], list[2]]);
  });

  it("keeps all of them when the task notification is off", () => {
    const tasks = [task("a", { dueLocalTime: "18:45" })];
    const list = [rem("a", "18:45")];
    expect(withoutSlotReminders(list, null)).toEqual(list);
    expect(
      withoutSlotReminders(list, build(tasks, at("07:00"), { show: { task: false } })),
    ).toEqual(list);
  });
});

describe("sent schedule", () => {
  it("is read back; garbage is ignored", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
    expect(readSentDay(storage)).toBeNull();
    const day = build([task("a")], at("07:00"));
    writeSentDay(storage, day);
    expect(readSentDay(storage)).toEqual(day);
    map.set(SHADE_KEY, "{bad");
    expect(readSentDay(storage)).toBeNull();
    map.set(SHADE_KEY, "{}");
    expect(readSentDay(storage)).toBeNull();
  });
});
