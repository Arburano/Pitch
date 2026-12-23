import type { FocusLocal, FocusState, FocusTick } from "./focusRule";

/**
 * Приклади для `focusAt` і його двійника `FocusRule.kt`. Відповіді написані руками, а не пораховані:
 * `focusRule.test.ts` перевіряє їх тут і тримає копію для Kotlin (`fixtures/focus-cases.json`).
 */

/** Час 21 груд 2026 (пн) у Києві (+02:00); `d` — наступні дні. */
export const at = (hhmm: string, d = 0) => Date.parse(`2026-12-${21 + d}T${hhmm}:00+02:00`);

type Slot = NonNullable<NonNullable<FocusState["day"]>["slots"]>[number];

const slot = (id: string, from: string, to: string, p: Partial<Slot> = {}, d = 0): Slot => ({
  taskId: id,
  start: at(from, d),
  end: at(to, d),
  time: from,
  name: `Task ${id}`,
  text: "",
  from: at("08:10", d),
  until: at("00:00", d + 1),
  nudgeUntil: null,
  ...p,
});

const day = (slots: Slot[], p: Record<string, unknown> = {}): FocusState => ({
  day: {
    timeZone: "Europe/Kyiv",
    until: at("00:00", 4),
    tasks: true,
    nudgeGapMs: 0,
    quiet: [
      { from: at("00:00"), to: at("08:00") },
      { from: at("23:30"), to: at("08:00", 1) },
    ],
    slots,
    mornings: [],
    ...p,
  },
  log: { snooze: {} },
  timer: null,
  done: [],
});

const timer = (id: string | null, from: string, p: Record<string, unknown> = {}) => ({
  entryId: "e",
  title: `Timer ${id} · Project`,
  plannedMs: 25 * 60_000,
  elapsedMs: 0,
  at: at(from),
  paused: false,
  taskId: id,
  ...p,
});

const checkin = (kind: "working" | "rest" | "dnd", from: string, until: string) => ({
  kind,
  text: null,
  at: at(from),
  until: at(until),
});

const A = slot("a", "18:45", "19:15");
const B = slot("b", "19:00", "19:30");
const one = day([A]);

const plan = (id: string, time: string, until: string, extraLeft = 3) => ({
  taskId: id,
  name: `Task ${id}`,
  byTimer: false,
  time,
  until: at(until),
  extraLeft,
});
const running = (id: string, time: string | null, name = `Task ${id}`) => ({
  taskId: id,
  name,
  byTimer: true,
  time,
  until: null,
  extraLeft: 3,
});

export interface FocusCase {
  name: string;
  state: FocusState;
  local?: FocusLocal;
  now: number;
  want: FocusTick;
}

const HORIZON = at("00:00", 4);

export const FOCUS_CASES: FocusCase[] = [
  // ── Плановий час [start, end) ──
  {
    name: "a minute before the start",
    state: one,
    now: at("18:44"),
    want: { task: null, nextAt: at("18:45") },
  },
  {
    name: "at the start",
    state: one,
    now: at("18:45"),
    want: { task: plan("a", "18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
  {
    name: "the last millisecond",
    state: one,
    now: at("19:15") - 1,
    want: { task: plan("a", "18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
  {
    name: "at the end",
    state: one,
    now: at("19:15"),
    want: { task: null, nextAt: at("23:30") },
  },
  {
    name: "a calculated time keeps its mark",
    state: day([slot("a", "18:45", "19:15", { time: "≈18:45" })]),
    now: at("19:00"),
    want: { task: plan("a", "≈18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
  {
    name: "a task without a known time never blocks",
    state: day([slot("a", "18:45", "19:15", { start: null, end: null, time: null })]),
    now: at("19:00"),
    want: { task: null, nextAt: at("23:30") },
  },
  {
    name: "overlap: the task that started last",
    state: day([A, B]),
    now: at("19:05"),
    want: { task: plan("b", "19:00–19:30", "19:30"), nextAt: at("19:15") },
  },
  {
    name: "overlap: the longer one goes on after it",
    state: day([slot("a", "18:00", "20:00"), B]),
    now: at("19:30"),
    want: { task: plan("a", "18:00–20:00", "20:00"), nextAt: at("20:00") },
  },
  {
    name: "works on a later day without the app",
    state: day([slot("a", "09:00", "10:00", {}, 3)]),
    now: at("09:30", 3),
    want: {
      task: { ...plan("a", "09:00–10:00", "10:00"), until: at("10:00", 3) },
      nextAt: at("10:00", 3),
    },
  },
  // ── Виконано, перенесено ──
  {
    name: "done in the shade, not applied yet",
    state: { ...one, done: ["a"] },
    now: at("19:00"),
    want: { task: null, nextAt: at("23:30") },
  },
  {
    name: "done one of two: the other goes on",
    state: { ...day([A, B]), done: ["b"] },
    now: at("19:05"),
    want: { task: plan("a", "18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
  {
    name: "moved or skipped: no slot",
    state: day([]),
    now: at("19:00"),
    want: { task: null, nextAt: at("23:30") },
  },
  // ── «Пізніше» ──
  {
    name: "«Later» lifts until the snooze ends",
    state: { ...one, log: { snooze: { a: at("19:10") } } },
    now: at("18:55"),
    want: { task: null, nextAt: at("19:10") },
  },
  {
    name: "after the snooze it blocks to the planned end",
    state: { ...one, log: { snooze: { a: at("19:10") } } },
    now: at("19:10"),
    want: { task: plan("a", "18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
  {
    name: "a snooze past the planned end does not extend it",
    state: { ...one, log: { snooze: { a: at("19:25") } } },
    now: at("19:26"),
    want: { task: null, nextAt: at("23:30") },
  },
  {
    name: "the next task blocks although the previous one is snoozed",
    state: { ...day([A, B]), log: { snooze: { a: at("19:10") } } },
    now: at("19:05"),
    want: { task: plan("b", "19:00–19:30", "19:30"), nextAt: at("19:15") },
  },
  {
    name: "«Later» on the current task does not bring back an older overlapping one",
    state: { ...day([A, B]), log: { snooze: { b: at("19:22") } } },
    now: at("19:05"),
    want: { task: null, nextAt: at("19:15") },
  },
  // ── Таймер ──
  {
    name: "a running timer blocks outside of the plan",
    state: { ...day([]), timer: timer("z", "12:00") },
    now: at("12:10"),
    want: { task: running("z", null, "Timer z · Project"), nextAt: at("00:00", 1) },
  },
  {
    name: "a timer on a task planned for later keeps its name",
    state: { ...one, timer: timer("a", "12:00") },
    now: at("12:10"),
    want: { task: running("a", null), nextAt: at("18:45") },
  },
  {
    name: "a timer inside the planned time shows it and has no end",
    state: { ...one, timer: timer("a", "18:50") },
    now: at("19:00"),
    want: { task: running("a", "18:45–19:15"), nextAt: at("19:15") },
  },
  {
    name: "a timer goes on after the pomodoro and the planned end",
    state: { ...one, timer: timer("a", "18:50") },
    now: at("20:00"),
    want: { task: running("a", null), nextAt: at("06:50", 1) },
  },
  {
    name: "a timer on another task wins over the plan",
    state: { ...one, timer: timer("z", "18:50") },
    now: at("19:00"),
    want: { task: running("z", null, "Timer z · Project"), nextAt: at("19:15") },
  },
  {
    name: "a paused timer does not count",
    state: { ...day([]), timer: timer("z", "12:00", { paused: true }) },
    now: at("12:10"),
    want: { task: null, nextAt: at("23:30") },
  },
  {
    name: "a paused timer leaves the planned time",
    state: { ...one, timer: timer("a", "18:50", { paused: true }) },
    now: at("19:00"),
    want: { task: plan("a", "18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
  {
    name: "a timer without a task does not count",
    state: { ...day([]), timer: timer(null, "12:00") },
    now: at("12:10"),
    want: { task: null, nextAt: at("23:30") },
  },
  {
    name: "a timer on a task done in the shade",
    state: { ...one, timer: timer("a", "18:50"), done: ["a"] },
    now: at("19:00"),
    want: { task: null, nextAt: at("23:30") },
  },
  {
    name: "a timer on a completed task",
    state: { ...day([]), timer: timer("a", "18:50", { taskDone: true }) },
    now: at("19:00"),
    want: { task: null, nextAt: at("23:30") },
  },
  {
    name: "«Later» pressed while the timer runs lifts too",
    state: { ...one, timer: timer("a", "18:45"), log: { snooze: { a: at("19:10") } } },
    now: at("18:55"),
    want: { task: null, nextAt: at("19:10") },
  },
  {
    name: "a timer started after «Later» blocks",
    state: { ...one, timer: timer("a", "18:52"), log: { snooze: { a: at("19:10") } } },
    now: at("18:55"),
    want: { task: running("a", "18:45–19:15"), nextAt: at("19:15") },
  },
  {
    name: "the same after the app sent the timer again",
    state: {
      ...one,
      timer: timer("a", "18:54", { elapsedMs: 2 * 60_000 }),
      log: { snooze: { a: at("19:10") } },
    },
    now: at("18:55"),
    want: { task: running("a", "18:45–19:15"), nextAt: at("19:15") },
  },
  {
    name: "a forgotten timer stops blocking after 12 hours",
    state: { ...day([]), timer: timer("z", "09:00") },
    now: at("21:00"),
    want: { task: null, nextAt: at("23:30") },
  },
  {
    name: "…and wakes up exactly then",
    state: { ...day([]), timer: timer("z", "09:00") },
    now: at("20:59"),
    want: { task: running("z", null, "Timer z · Project"), nextAt: at("21:00") },
  },
  // ── Тихі години ──
  {
    name: "never in quiet hours",
    state: day([slot("a", "07:30", "08:30")]),
    now: at("07:45"),
    want: { task: null, nextAt: at("08:00") },
  },
  {
    name: "after quiet hours the rest of the task",
    state: day([slot("a", "07:30", "08:30")]),
    now: at("08:00"),
    want: { task: plan("a", "07:30–08:30", "08:30"), nextAt: at("08:30") },
  },
  {
    name: "quiet hours start in the middle of a task",
    state: day([slot("a", "23:00", "23:50")]),
    now: at("23:10"),
    want: { task: plan("a", "23:00–23:50", "23:50"), nextAt: at("23:30") },
  },
  {
    name: "a timer works in quiet hours",
    state: { ...day([]), timer: timer("z", "07:00") },
    now: at("07:10"),
    want: { task: running("z", null, "Timer z · Project"), nextAt: at("19:00") },
  },
  // ── Винятки з екрана-заглушки ──
  {
    name: "«5 more min»",
    state: one,
    local: { date: "2026-12-21", extra: { a: 1 }, pause: { a: at("18:55") } },
    now: at("18:52"),
    want: { task: null, nextAt: at("18:55") },
  },
  {
    name: "after the 5 minutes, two are left",
    state: one,
    local: { date: "2026-12-21", extra: { a: 1 }, pause: { a: at("18:55") } },
    now: at("18:55"),
    want: { task: plan("a", "18:45–19:15", "19:15", 2), nextAt: at("19:15") },
  },
  {
    name: "all three are used",
    state: one,
    local: { date: "2026-12-21", extra: { a: 3 }, pause: { a: at("19:05") } },
    now: at("19:06"),
    want: { task: plan("a", "18:45–19:15", "19:15", 0), nextAt: at("19:15") },
  },
  {
    name: "the 5 minutes of one task are not for the next",
    state: day([A, B]),
    local: { date: "2026-12-21", extra: { a: 1 }, pause: { a: at("19:03") } },
    now: at("19:01"),
    want: { task: plan("b", "19:00–19:30", "19:30"), nextAt: at("19:15") },
  },
  {
    name: "exceptions of yesterday do not count",
    state: one,
    local: { date: "2026-12-20", extra: { a: 3 }, pause: { a: at("19:10") } },
    now: at("19:00"),
    want: { task: plan("a", "18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
  // ── Не впевнені — без вікна ──
  {
    name: "empty state",
    state: {},
    now: at("19:00"),
    want: { task: null, nextAt: null },
  },
  {
    name: "a timer without a schedule",
    state: { timer: timer("z", "18:50") },
    now: at("19:00"),
    want: { task: null, nextAt: null },
  },
  {
    name: "a schedule older than its last day",
    state: { ...one, timer: timer("z", "19:00", { at: at("23:50", 3) }) },
    now: HORIZON,
    want: { task: null, nextAt: null },
  },
  {
    name: "a schedule of an old version without its last day",
    state: day([A], { until: null }),
    now: at("19:00"),
    want: { task: null, nextAt: null },
  },
  {
    name: "unknown time zone",
    state: day([A], { timeZone: "Mars/Olympus" }),
    now: at("19:00"),
    want: { task: null, nextAt: null },
  },
  {
    name: "no time zone",
    state: day([A], { timeZone: "" }),
    now: at("19:00"),
    want: { task: null, nextAt: null },
  },
  {
    name: "damaged fields",
    state: {
      day: {
        timeZone: "Europe/Kyiv",
        until: HORIZON,
        slots: [null, 7, { taskId: "a", start: "18:45", end: at("19:15") }, { ...A, end: A.start }],
        quiet: "no",
      },
      log: null,
      timer: { taskId: "z", at: null, elapsedMs: 0, paused: false },
    } as unknown as FocusState,
    now: at("19:00"),
    want: { task: null, nextAt: HORIZON },
  },
  {
    name: "the last day ends at midnight",
    state: day([slot("a", "23:00", "23:50", {}, 3)], { quiet: [] }),
    now: at("23:55", 3),
    want: { task: null, nextAt: HORIZON },
  },
  {
    name: "another time zone: the planned wall clock",
    state: day([slot("a", "18:45", "19:15", { time: null })], { timeZone: "America/New_York" }),
    now: at("19:00"),
    want: { task: plan("a", "11:45–12:15", "19:15"), nextAt: at("19:15") },
  },
  // ── «Чим я зайнятий» ──
  {
    name: "resting: no plan until the end",
    state: { ...one, checkin: checkin("rest", "18:50", "19:05") },
    now: at("19:00"),
    want: { task: null, nextAt: at("19:05") },
  },
  {
    name: "the rest is over",
    state: { ...one, checkin: checkin("rest", "18:50", "19:05") },
    now: at("19:05"),
    want: { task: plan("a", "18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
  {
    name: "do not disturb: no plan",
    state: { ...one, checkin: checkin("dnd", "18:50", "19:05") },
    now: at("19:00"),
    want: { task: null, nextAt: at("19:05") },
  },
  {
    name: "working on something else: the plan stays",
    state: { ...one, checkin: checkin("working", "18:50", "19:50") },
    now: at("19:00"),
    want: { task: plan("a", "18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
  {
    name: "a rest pressed while the timer runs",
    state: { ...one, timer: timer("a", "18:45"), checkin: checkin("rest", "18:50", "19:05") },
    now: at("19:00"),
    want: { task: null, nextAt: at("19:05") },
  },
  {
    name: "a timer started during the rest",
    state: { ...one, timer: timer("a", "18:55"), checkin: checkin("rest", "18:50", "19:05") },
    now: at("19:00"),
    want: { task: running("a", "18:45–19:15"), nextAt: at("19:15") },
  },
  {
    name: "do not disturb while the timer runs: the plan stays",
    state: { ...one, timer: timer("a", "18:45"), checkin: checkin("dnd", "18:50", "19:05") },
    now: at("19:00"),
    want: { task: running("a", "18:45–19:15"), nextAt: at("19:15") },
  },
  {
    name: "a damaged state does not hide the plan",
    state: { ...one, checkin: { kind: "rest", at: at("18:50") } },
    now: at("19:00"),
    want: { task: plan("a", "18:45–19:15", "19:15"), nextAt: at("19:15") },
  },
];

export interface FocusLocalCase {
  name: string;
  local: FocusLocal;
  taskId: string;
  date: string;
  now: number;
  want: FocusLocal;
}

const D = "2026-12-21";
export const LOCAL_CASES: FocusLocalCase[] = [
  {
    name: "first 5 minutes",
    local: {},
    taskId: "a",
    date: D,
    now: at("19:00"),
    want: { date: D, extra: { a: 1 }, pause: { a: at("19:05") } },
  },
  {
    name: "third 5 minutes",
    local: { date: D, extra: { a: 2, b: 1 }, pause: { a: at("18:55") } },
    taskId: "a",
    date: D,
    now: at("19:00"),
    want: { date: D, extra: { a: 3, b: 1 }, pause: { a: at("19:05") } },
  },
  {
    name: "a fourth is not given",
    local: { date: D, extra: { a: 3 }, pause: { a: at("18:55") } },
    taskId: "a",
    date: D,
    now: at("19:00"),
    want: { date: D, extra: { a: 3 }, pause: { a: at("18:55") } },
  },
  {
    name: "a new day starts from zero",
    local: { date: "2026-12-20", extra: { a: 3 } },
    taskId: "a",
    date: D,
    now: at("09:00"),
    want: { date: D, extra: { a: 1 }, pause: { a: at("09:05") } },
  },
];
