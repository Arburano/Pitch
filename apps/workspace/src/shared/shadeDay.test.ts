import { describe, expect, it } from "vitest";
import type { DayNote, DaySlot } from "../platform/notify";
import {
  dropTask,
  EMPTY_LOG,
  eveningText,
  migrateState,
  type ShadeState,
  type ShadeTick,
  snoozeTask,
  TASK_SNOOZE_MS,
  tickDay,
} from "./shadeDay";

const labels = { taskNext: "Далі о {time} · {title}", taskNotStarted: "Ще не почато" };
/** Місцевий час у Києві (UTC+2) 21 грудня; `day` — зсув доби. */
const at = (hhmm: string, day = 0) => Date.parse(`2026-12-21T${hhmm}:00+02:00`) + day * 86_400_000;
const MIN = 60_000;

const slot = (
  taskId: string,
  time: string | null,
  over: Partial<DaySlot> = {},
  day = 0,
): DaySlot => {
  const start = time ? at(time.replace("≈", ""), day) : null;
  return {
    taskId,
    start,
    end: start === null ? null : start + 30 * MIN,
    time,
    name: `Task ${taskId}`,
    text: `text ${taskId}`,
    from: at("08:10", day),
    until: at("00:00", day + 1),
    nudgeUntil: null,
    ...over,
  };
};

const note = (slots: DaySlot[], over: Partial<DayNote> = {}): DayNote => ({
  timeZone: "Europe/Kyiv",
  until: at("00:00", 4),
  tasks: true,
  nudgeGapMs: 20 * MIN,
  quiet: [],
  slots,
  mornings: [],
  ...over,
});

const checkin = (kind: "working" | "rest" | "dnd", from: string, until: string) => ({
  kind,
  text: null,
  at: at(from),
  until: at(until),
});

/** Програє шторку: як приймач Kotlin, що тримає `state.json` і один будильник. */
function shade(day: DayNote) {
  const st: ShadeState = { day, log: EMPTY_LOG, timer: null };
  const run = (now: number, silent = false): ShadeTick => {
    const r = tickDay(st, now, silent, labels);
    st.log = r.log;
    return r;
  };
  return {
    st,
    run,
    done(id: string, now: number) {
      st.day = dropTask(st.day, id);
      return run(now, true);
    },
    later(id: string, now: number) {
      st.log = snoozeTask(st.log, id, now);
      return run(now, true);
    },
  };
}

describe("one task at a time", () => {
  it("starts the title with the time: exact when set by the owner, ≈ when planned, none without it", () => {
    const one = (s: DaySlot, now: number) => shade(note([s])).run(now).task?.title;
    expect(one(slot("a", "18:45"), at("18:45"))).toBe("18:45 · Task a");
    expect(one(slot("a", "≈20:45"), at("20:45"))).toBe("≈20:45 · Task a");
    expect(one(slot("a", null), at("12:00"))).toBe("Task a");
  });

  it("shows the next task silently, rings at its start, wakes exactly then", () => {
    const s = shade(note([slot("a", "09:00"), slot("b", "≈10:00")]));
    const early = s.run(at("08:30"));
    expect(early.task).toMatchObject({
      mode: "next",
      title: "Далі о 09:00 · Task a",
      alert: false,
      later: false,
    });
    expect(early.nextAt).toBe(at("09:00"));
    const start = s.run(at("09:00"));
    expect(start.task).toMatchObject({ mode: "current", taskId: "a", alert: true });
    expect(start.nextAt).toBe(at("10:00"));
    // Повторне малювання (оновлення APK, зміна мови) не дзвонить удруге.
    expect(s.run(at("09:05")).task).toMatchObject({ taskId: "a", alert: false });
  });

  it("does not show the day before its morning, except a task that starts earlier", () => {
    const s = shade(note([slot("a", "07:00"), slot("b", "09:00")]));
    expect(s.run(at("00:10")).task).toBeNull();
    expect(s.run(at("07:00")).task).toMatchObject({ taskId: "a", alert: true });
    expect(s.done("a", at("07:20")).task).toBeNull();
    expect(s.run(at("08:10")).task).toMatchObject({ mode: "next", taskId: "b" });
  });

  it("after «Done» shows the next task at once; the wake-up stays at its start", () => {
    const s = shade(note([slot("a", "09:00"), slot("b", "≈10:00")]));
    s.run(at("09:00"));
    const r = s.done("a", at("09:20"));
    expect(r.task).toMatchObject({ mode: "next", title: "Далі о ≈10:00 · Task b", alert: false });
    expect(r.nextAt).toBe(at("10:00"));
    s.run(at("10:00"));
    expect(s.done("b", at("10:10")).task).toBeNull();
  });

  it("an ignored task is replaced by the next start and does not come back after it", () => {
    const s = shade(note([slot("a", "09:00"), slot("b", "10:00"), slot("c", "11:00")]));
    s.run(at("09:00"));
    expect(s.run(at("09:50")).task?.taskId).toBe("a");
    expect(s.run(at("10:00")).task).toMatchObject({ taskId: "b", alert: true });
    expect(s.done("b", at("10:05")).task).toMatchObject({ mode: "next", taskId: "c" });
  });

  it("two tasks at the same minute: one after the other", () => {
    const s = shade(note([slot("a", "09:00"), slot("b", "09:00")]));
    expect(s.run(at("09:00")).task?.taskId).toBe("a");
    expect(s.done("a", at("09:10")).task).toMatchObject({ mode: "current", taskId: "b" });
  });

  it("without times goes through the tasks in order, a timed one takes over at its start", () => {
    const s = shade(note([slot("t", "12:00"), slot("a", null), slot("b", null)]));
    expect(s.run(at("09:00")).task).toMatchObject({ mode: "current", taskId: "a", alert: false });
    expect(s.done("a", at("09:30")).task?.taskId).toBe("b");
    expect(s.run(at("12:00")).task).toMatchObject({ taskId: "t", alert: true });
    expect(s.done("t", at("12:30")).task?.taskId).toBe("b");
  });

  it("works for days without the app and ends with the last one", () => {
    const s = shade(
      note([slot("a", "22:00"), slot("b", "09:00", {}, 1), slot("c", "09:00", {}, 3)]),
    );
    expect(s.run(at("22:00")).task?.taskId).toBe("a");
    const midnight = s.run(at("00:00", 1));
    expect(midnight.task).toBeNull();
    expect(midnight.nextAt).toBe(at("08:10", 1));
    expect(s.run(at("09:00", 1)).task).toMatchObject({ taskId: "b", alert: true });
    expect(s.run(at("09:00", 3)).task).toMatchObject({ taskId: "c", alert: true });
    expect(s.run(at("00:00", 4))).toMatchObject({ task: null, nextAt: null });
  });

  it("rings after a reboot for a task that started while the phone was off", () => {
    const s = shade(note([slot("a", "09:00")]));
    expect(s.run(at("09:40")).task).toMatchObject({ taskId: "a", alert: true });
  });

  it("nothing rings while the user is in the app, and not later either", () => {
    const s = shade(note([slot("a", "09:00")]));
    expect(s.run(at("09:01"), true).task).toMatchObject({ taskId: "a", alert: false });
    expect(s.run(at("09:02")).task?.alert).toBe(false);
  });

  it("the toggle off leaves only the morning plan", () => {
    const m = { date: "2026-12-21", at: at("08:10"), title: "t", text: "x" };
    const s = shade(note([slot("a", "09:00")], { tasks: false, mornings: [m] }));
    expect(s.run(at("08:00"))).toMatchObject({ task: null, nextAt: at("08:10") });
    expect(s.run(at("08:10"))).toMatchObject({ task: null, morning: m, nextAt: null });
  });
});

describe("«Later»", () => {
  it("hides the task for 20 minutes, then rings again with the time the owner set", () => {
    const s = shade(note([slot("a", "18:45")]));
    s.run(at("18:45"));
    const r = s.later("a", at("18:50"));
    expect(r.task).toMatchObject({ mode: "next", title: "Далі о 19:10 · Task a" });
    expect(r.nextAt).toBe(at("18:50") + TASK_SNOOZE_MS);
    const back = s.run(at("19:10"));
    expect(back.task).toMatchObject({ mode: "current", title: "18:45 · Task a", alert: true });
  });

  it("a task that starts meanwhile is current until the snoozed one returns, then comes back", () => {
    const s = shade(note([slot("a", "18:45"), slot("b", "19:00"), slot("c", "20:00")]));
    s.run(at("18:45"));
    s.later("a", at("18:50"));
    expect(s.run(at("19:00")).task).toMatchObject({ taskId: "b", alert: true });
    expect(s.run(at("19:10")).task).toMatchObject({ taskId: "a", alert: true });
    expect(s.done("a", at("19:15")).task).toMatchObject({ mode: "current", taskId: "b" });
    expect(s.run(at("20:00")).task?.taskId).toBe("c");
  });

  it("a snoozed and then ignored task does not come back after the next one", () => {
    const s = shade(note([slot("a", "18:45"), slot("c", "20:00")]));
    s.run(at("18:45"));
    s.later("a", at("18:50"));
    s.run(at("19:10"));
    s.run(at("20:00"));
    expect(s.done("c", at("20:10")).task).toBeNull();
  });

  it("survives midnight and a new schedule from the app", () => {
    const s = shade(note([slot("a", "23:45")]));
    s.run(at("23:45"));
    s.later("a", at("23:50"));
    s.st.day = note([slot("a", "≈23:55")]);
    expect(s.run(at("23:56")).task).toMatchObject({ mode: "next", taskId: "a" });
    expect(s.run(at("00:10", 1)).task).toMatchObject({ mode: "current", taskId: "a", alert: true });
    expect(s.run(at("01:10", 1)).task).toBeNull();
  });

  it("does not move the same task of another day", () => {
    const s = shade(note([slot("a", null), slot("a", null, {}, 1)]));
    s.run(at("23:00"));
    s.later("a", at("23:10"));
    expect(s.run(at("09:00", 1)).task).toMatchObject({ taskId: "a", alert: false });
  });
});

describe("«not started»", () => {
  const nudgeable = (id: string, time: string, until: string) =>
    slot(id, time, { nudgeUntil: at(until) });

  it("rings once, 20 minutes after the start, on the same notification", () => {
    const s = shade(note([nudgeable("a", "≈09:00", "10:00")]));
    expect(s.run(at("09:00")).nextAt).toBe(at("09:20"));
    const r = s.run(at("09:20"));
    expect(r.task).toMatchObject({
      taskId: "a",
      nudge: true,
      alert: true,
      text: "Ще не почато · text a",
    });
    expect(s.run(at("09:21")).task).toMatchObject({ nudge: false, alert: false, text: "text a" });
    expect(s.run(at("09:45")).task?.nudge).toBe(false);
  });

  it("only in blocks with nudges and only when they are on", () => {
    const off = shade(note([nudgeable("a", "09:00", "10:00")], { nudgeGapMs: 0 }));
    off.run(at("09:00"));
    expect(off.run(at("09:20")).task?.nudge).toBe(false);
    const plain = shade(note([slot("a", "09:00")]));
    plain.run(at("09:00"));
    expect(plain.run(at("09:20")).task?.nudge).toBe(false);
  });

  it("never while a timer runs; a paused timer does not hold it", () => {
    const s = shade(note([nudgeable("a", "09:00", "10:00"), nudgeable("b", "11:00", "12:00")]));
    s.run(at("09:00"));
    s.st.timer = { taskId: "x", paused: false };
    expect(s.run(at("09:20")).task?.nudge).toBe(false);
    s.st.timer = { taskId: "x", paused: true };
    s.run(at("11:00"));
    expect(s.run(at("11:20")).task?.nudge).toBe(true);
  });

  it("never in quiet hours and never much later than planned", () => {
    const quiet = [{ from: at("09:10"), to: at("09:30") }];
    const q = shade(note([nudgeable("a", "09:00", "10:00")], { quiet }));
    q.run(at("09:00"));
    expect(q.run(at("09:20")).task?.nudge).toBe(false);
    expect(q.run(at("09:31")).task?.nudge).toBe(false);
    const late = shade(note([nudgeable("a", "09:00", "10:00")]));
    late.run(at("09:00"));
    expect(late.run(at("09:40")).task?.nudge).toBe(false);
  });

  it("keeps at least 20 minutes between nudges, without a daily cap", () => {
    // Кожні 25 хв нова задача: підказки лишаються на відстані ≥ 20 хв одна від одної.
    const times = Array.from({ length: 16 }, (_, i) => at("09:00") + i * 25 * MIN);
    const slots = times.map((start, i) =>
      slot(`t${i}`, "09:00", { start, end: start + 25 * MIN, nudgeUntil: start + 25 * MIN }),
    );
    const s = shade(note(slots));
    const nudges: number[] = [];
    let now = at("08:59");
    for (let guard = 0; guard < 200; guard++) {
      const r = s.run(now);
      if (r.task?.nudge) nudges.push(now);
      if (r.nextAt === null) break;
      now = r.nextAt;
    }
    expect(nudges).toHaveLength(16);
    for (let i = 1; i < nudges.length; i++) {
      expect((nudges[i] ?? 0) - (nudges[i - 1] ?? 0)).toBeGreaterThanOrEqual(20 * MIN);
    }
  });

  it("waits for the pause after a nudge of the previous task", () => {
    const s = shade(note([nudgeable("a", "09:00", "09:30"), nudgeable("b", "09:05", "10:00")]));
    s.st.log = { ...EMPTY_LOG, nudgeAt: at("09:15") };
    expect(s.run(at("09:25")).task).toMatchObject({ taskId: "b", nudge: false });
    expect(s.run(at("09:35")).task).toMatchObject({ taskId: "b", nudge: true });
  });
});

describe("«What I'm doing»", () => {
  const day = () => note([slot("a", "09:00", { nudgeUntil: at("11:00"), end: at("11:00") })]);

  it("a task that starts during a rest rings when the rest ends", () => {
    const s = shade(day());
    s.st.checkin = checkin("rest", "08:50", "09:20");
    const r = s.run(at("09:00"));
    expect(r.task).toMatchObject({ taskId: "a", alert: false });
    expect(r.nextAt).toBe(at("09:20"));
    expect(s.run(at("09:20")).task?.alert).toBe(true);
    // «Не почав» — за 20 хв після відпочинку, а не одразу.
    expect(s.run(at("09:21")).nextAt).toBe(at("09:40"));
    expect(s.run(at("09:40")).task?.nudge).toBe(true);
  });

  it("after a rest the task that already rang rings again; after «do not disturb» it does not", () => {
    for (const kind of ["rest", "dnd"] as const) {
      const s = shade(day());
      expect(s.run(at("09:00")).task?.alert).toBe(true);
      s.st.checkin = checkin(kind, "09:05", "09:35");
      expect(s.run(at("09:05"), true).task?.alert).toBe(false);
      expect(s.run(at("09:25")).task?.nudge).toBe(false);
      expect(s.run(at("09:35")).task?.alert).toBe(kind === "rest");
    }
  });

  it("ended in the shade: nothing rings right away", () => {
    const s = shade(day());
    s.st.checkin = checkin("rest", "08:50", "09:20");
    s.run(at("09:00"));
    s.st.checkin.until = at("09:10");
    expect(s.run(at("09:10"), true).task?.alert).toBe(false);
    expect(s.run(at("09:20")).task?.alert).toBe(false);
  });

  it("working on something else: the start rings, «not started» waits", () => {
    const s = shade(day());
    s.st.checkin = checkin("working", "08:50", "09:50");
    expect(s.run(at("09:00")).task?.alert).toBe(true);
    expect(s.run(at("09:20")).task?.nudge).toBe(false);
    expect(s.run(at("09:50")).nextAt).toBe(at("10:10"));
    expect(s.run(at("10:10")).task?.nudge).toBe(true);
  });

  it("the end of the state wakes the shade even without a schedule", () => {
    const st = {
      day: null,
      log: EMPTY_LOG,
      timer: null,
      checkin: checkin("dnd", "09:00", "10:00"),
    };
    expect(tickDay(st, at("09:30"), false, labels).nextAt).toBe(at("10:00"));
    expect(tickDay(st, at("10:00"), false, labels).nextAt).toBeNull();
  });
});

describe("timer on the task", () => {
  it("drops «Start» and does not ring about a task already being done", () => {
    const s = shade(note([slot("a", "09:00")]));
    s.st.timer = { taskId: "a", paused: false };
    expect(s.run(at("09:00")).task).toMatchObject({ taskId: "a", start: false, alert: false });
    s.st.timer = null;
    expect(s.run(at("09:30")).task).toMatchObject({ start: true, alert: false });
  });
});

describe("morning plan", () => {
  const m = (day: number) => ({
    date: `2026-12-${21 + day}`,
    at: at("08:10", day),
    title: "План на день: 5 задач",
    text: "Перша — 09:00 · A",
  });

  it("comes once a day at its time", () => {
    const s = shade(note([slot("a", "09:00")], { mornings: [m(0), m(1)] }));
    expect(s.run(at("08:00")).nextAt).toBe(at("08:10"));
    expect(s.run(at("08:10")).morning).toEqual(m(0));
    expect(s.run(at("08:11")).morning).toBeNull();
    // Новий розклад від застосунку того самого ранку не повторює його.
    s.st.day = note([slot("a", "09:00")], { mornings: [m(0), m(1)] });
    expect(s.run(at("08:12")).morning).toBeNull();
    expect(s.run(at("08:10", 1)).morning).toEqual(m(1));
  });

  it("is skipped when more than 2 hours late or when the app is open", () => {
    expect(shade(note([], { mornings: [m(0)] })).run(at("09:30")).morning).toEqual(m(0));
    expect(shade(note([], { mornings: [m(0)] })).run(at("10:11")).morning).toBeNull();
    const s = shade(note([], { mornings: [m(0)] }));
    expect(s.run(at("08:10"), true).morning).toBeNull();
    expect(s.run(at("08:11")).morning).toBeNull();
  });
});

describe("evening plan", () => {
  const e = (day: number) => ({
    date: `2026-12-${21 + day}`,
    at: at("21:30", day),
    title: "Час скласти план на завтра",
    sections: [
      {
        short: "на завтра {n}",
        label: "На завтра",
        empty: "На завтра ще нічого немає",
        items: [],
      },
      {
        short: "не зроблено {n}",
        label: "Не зроблено",
        empty: "",
        items: ["a", "b", "c", "d"].map((x) => ({ taskId: x, name: `Task ${x}` })),
      },
      { short: "у «Вхідних» {n}", label: "Вхідні", empty: "", items: [] },
    ],
  });

  it("comes every evening, also without the task card and right after an action", () => {
    const s = shade(note([], { tasks: false, evenings: [e(0), e(1)] }));
    expect(s.run(at("20:00")).nextAt).toBe(at("21:30"));
    // Натиснута о 21:30 кнопка в шторці не з'їдає вечірній план.
    expect(s.run(at("21:30"), true).evening?.date).toBe("2026-12-21");
    expect(s.run(at("21:31"))).toMatchObject({ evening: null, nextAt: at("21:30", 1) });
    expect(s.run(at("21:30", 1)).evening?.date).toBe("2026-12-22");
  });

  it("is skipped when it is night already or the app has shown it", () => {
    expect(shade(note([], { evenings: [e(0)] })).run(at("23:20")).evening).not.toBeNull();
    expect(shade(note([], { evenings: [e(0)] })).run(at("23:40")).evening).toBeNull();
    const seen = note([], { evenings: [e(0)], eveningSeen: "2026-12-21" });
    expect(shade(seen).run(at("21:30")).evening).toBeNull();
  });

  it("waits for the end of «do not disturb»", () => {
    const s = shade(note([], { evenings: [e(0)] }));
    s.st.checkin = checkin("dnd", "21:00", "22:00");
    expect(s.run(at("21:30"))).toMatchObject({ evening: null, nextAt: at("22:00") });
    expect(s.run(at("22:00")).evening?.date).toBe("2026-12-21");
  });

  it("writes the lists without what was done in the shade", () => {
    expect(eveningText(e(0))).toEqual({
      text: "не зроблено 4",
      lines: ["На завтра ще нічого немає", "Не зроблено (4): Task a, Task b, Task c +1"],
    });
    const after = dropTask(note([], { evenings: [e(0)] }), "b");
    const left = after?.evenings?.[0];
    expect(left && eveningText(left).lines[1]).toBe("Не зроблено (3): Task a, Task c, Task d");
  });
});

describe("state.json", () => {
  it("v1 → v2 drops only the old summary; v2 and garbage pass through", () => {
    const v1 = { today: { count: 7, items: [] }, timer: { entryId: "e" }, reminders: [1] };
    expect(migrateState(v1)).toEqual({ v: 2, timer: { entryId: "e" }, reminders: [1] });
    expect(migrateState({})).toEqual({ v: 2 });
    const v2 = { v: 2, day: null };
    expect(migrateState(v2)).toBe(v2);
  });

  it("without a schedule there is nothing to show", () => {
    expect(tickDay({ day: null, log: EMPTY_LOG, timer: null }, 1, false, labels)).toMatchObject({
      task: null,
      morning: null,
      nextAt: null,
    });
  });

  it("keeps what is completed in the shade for the plan window, under its own day", () => {
    const day = note([slot("a", "09:00"), slot("a", "09:00", {}, 1), slot("b", "10:00")]);
    const after = dropTask(day, "a");
    expect(after?.slots.map((s) => s.taskId)).toEqual(["b"]);
    expect(after?.done).toEqual([{ taskId: "a", name: "Task a", until: at("00:00", 1) }]);
    // Повторне натискання нічого не додає.
    expect(dropTask(after, "a")).toEqual(after);
  });
});
