import type { Message, QuestionView, Thread } from "@study/agent-module";
import type { TaskView, TimerView } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import type { TFunction } from "../i18n";
import { uk } from "../i18n/uk";
import type { TimerNote } from "../platform/notify";
import {
  agentNote,
  applyTimerAction,
  chronometer,
  notifyLabels,
  questionNote,
  reminderNotes,
  timerNote,
  timerTitle,
} from "./notifyPayload";

const t: TFunction = (key, params) =>
  uk[key].replace(/\{(\w+)\}/g, (_, n: string) => String(params?.[n] ?? `{${n}}`));

const MIN = 60_000;
const T0 = Date.parse("2026-12-15T10:00:00Z");

const view = (over: Partial<TimerView["entry"]> = {}, state: "running" | "paused" = "running") =>
  ({
    entry: {
      id: "e1",
      taskId: "t1",
      kind: "pomodoro",
      plannedMinutes: 25,
      startedAt: new Date(T0 - 10 * MIN).toISOString(),
      endedAt: null,
      pausedMs: 0,
      pausedAt: null,
      ...over,
    },
    state,
    taskTitle: "Write report",
    projectName: "Work",
  }) as unknown as TimerView;

describe("timer", () => {
  it("titles «Задача · Проєкт»", () => {
    expect(timerTitle({ taskTitle: "A", projectName: "B" })).toBe("A · B");
    expect(timerTitle({ taskTitle: null, projectName: "B" })).toBe("B");
    expect(timerTitle({ taskTitle: null, projectName: null })).toBeNull();
  });

  it("builds the note from the entry fields at the given moment", () => {
    expect(timerNote(null, T0, "Таймер")).toBeNull();
    expect(timerNote(view(), T0, "Таймер")).toEqual({
      entryId: "e1",
      title: "Write report · Work",
      plannedMs: 25 * MIN,
      elapsedMs: 10 * MIN,
      at: T0,
      paused: false,
      taskId: "t1",
    });
    const sw = timerNote(view({ kind: "stopwatch", plannedMinutes: null }), T0, "Таймер");
    expect(sw?.plannedMs).toBeNull();
    const paused = timerNote(
      view({ pausedAt: new Date(T0 - 4 * MIN).toISOString() }, "paused"),
      T0,
      "Таймер",
    );
    expect(paused).toMatchObject({ paused: true, elapsedMs: 6 * MIN });
  });

  const note = (over: Partial<TimerNote> = {}): TimerNote => ({
    entryId: "e1",
    title: "x",
    plannedMs: 25 * MIN,
    elapsedMs: 10 * MIN,
    at: T0,
    paused: false,
    ...over,
  });

  it("counts a running pomodoro down to its end (alarm at the same moment)", () => {
    const c = chronometer(note(), T0 + MIN);
    expect(c).toEqual({
      elapsedMs: 11 * MIN,
      paused: false,
      countDown: true,
      whenMs: T0 + 15 * MIN,
      endAtMs: T0 + 15 * MIN,
    });
  });

  it("counts a stopwatch and an overrun pomodoro up", () => {
    expect(chronometer(note({ plannedMs: null }), T0)).toMatchObject({
      countDown: false,
      whenMs: T0 - 10 * MIN,
      endAtMs: null,
    });
    expect(chronometer(note(), T0 + 20 * MIN)).toMatchObject({
      elapsedMs: 30 * MIN,
      countDown: false,
      whenMs: T0 - 10 * MIN,
      endAtMs: null,
    });
  });

  it("freezes on pause and continues after resume (shade actions)", () => {
    const paused = applyTimerAction(note(), "pause", T0 + 5 * MIN);
    expect(paused).toMatchObject({ paused: true, elapsedMs: 15 * MIN, at: T0 + 5 * MIN });
    if (!paused) throw new Error("paused");
    expect(chronometer(paused, T0 + 60 * MIN)).toMatchObject({
      elapsedMs: 15 * MIN,
      endAtMs: null,
    });
    const resumed = applyTimerAction(paused, "resume", T0 + 60 * MIN);
    if (!resumed) throw new Error("resumed");
    expect(chronometer(resumed, T0 + 61 * MIN)).toMatchObject({
      elapsedMs: 16 * MIN,
      countDown: true,
      endAtMs: T0 + 61 * MIN + 9 * MIN,
    });
    expect(applyTimerAction(note(), "stop", T0)).toBeNull();
  });

  it("ignores a clock that went backwards", () => {
    expect(chronometer(note(), T0 - MIN).elapsedMs).toBe(10 * MIN);
  });
});

const task = (id: string, over: Partial<TaskView> = {}) =>
  ({
    id,
    title: `Task ${id}`,
    status: "todo",
    dueLocalDate: "2026-12-15",
    dueLocalTime: null,
    timeZone: "Europe/Kyiv",
    reminders: [],
    ...over,
  }) as unknown as TaskView;

describe("reminders", () => {
  it("schedules the next fires with relative day labels", () => {
    const now = Date.parse("2026-12-15T06:00:00Z"); // 08:00 у Києві
    const list = reminderNotes(
      [
        task("a", { dueLocalTime: "12:00", reminders: [0, 30] }),
        task("b", { dueLocalDate: "2026-12-16", reminders: [0] }),
        task("c", { status: "done", reminders: [0] }),
        task("d", { dueLocalDate: null, reminders: [0] }),
      ],
      now,
      t,
      "uk",
      "Europe/Kyiv",
    );
    expect(list.map((r) => [r.taskId, new Date(r.at).toISOString(), r.text])).toEqual([
      ["a", "2026-12-15T09:30:00.000Z", "Сьогодні · 12:00"],
      ["a", "2026-12-15T10:00:00.000Z", "Сьогодні · 12:00"],
      ["b", "2026-12-16T07:00:00.000Z", "Сьогодні"],
    ]);
    expect(list[0]?.id).toBe(`a:${Date.parse("2026-12-15T09:30:00Z")}`);
  });
});

describe("agent", () => {
  const msg = (role: string, text: string, createdAt: number) =>
    ({ role, text, createdAt }) as unknown as Message;

  it("keeps the last user and assistant messages", () => {
    const n = agentNote(
      { id: "th", title: "" } as Thread,
      [
        msg("user", "hi", 1),
        msg("tool", "x", 2),
        msg("assistant", "hello", 3),
        msg("assistant", " ", 4),
      ],
      "Агент",
    );
    expect(n).toEqual({
      threadId: "th",
      title: "Агент",
      messages: [
        { text: "hi", user: true, at: 1 },
        { text: "hello", user: false, at: 3 },
      ],
      question: null,
    });
  });

  const q = (n: number, over: Partial<QuestionView> = {}) =>
    ({
      id: "q",
      question: "Що далі?",
      status: "open",
      multi: false,
      allowOther: true,
      expiresAt: new Date(T0).toISOString(),
      options: Array.from({ length: n }, (_, i) => ({ id: `o${i}`, label: `L${i}` })),
      ...over,
    }) as QuestionView;

  it("shows all options as buttons or none; «Other…» only when there is room", () => {
    const note = (x: QuestionView) => questionNote([x], T0 - 1);
    expect(note(q(2))).toEqual({
      id: "q",
      text: "Що далі?",
      options: [
        { id: "o0", label: "L0" },
        { id: "o1", label: "L1" },
      ],
      other: true,
      expiresAt: T0,
    });
    expect(note(q(3))).toMatchObject({ options: { length: 3 }, other: false });
    expect(note(q(4))).toMatchObject({ options: [], other: false });
    expect(note(q(2, { multi: true }))).toMatchObject({ options: [], other: false });
    expect(note(q(2, { status: "answered" }))).toBeNull();
    expect(questionNote([q(2)], T0)).toBeNull();
  });

  it("the open question is the last message of the agent", () => {
    const n = agentNote(
      { id: "th", title: "T" } as Thread,
      [msg("user", "hi", 1)],
      "",
      questionNote([q(2)], T0 - 1),
    );
    expect(n.messages.at(-1)).toEqual({ text: "Що далі?", user: false, at: 1 });
  });
});

describe("labels", () => {
  it("keep the placeholders Kotlin fills in", () => {
    const l = notifyLabels(t);
    expect(l.taskNext).toBe("Далі о {time} · {title}");
    expect(l.timerPaused).toContain("{time}");
    expect(l.timerEndText).toContain("{title}");
    expect(Object.values(l).every((v) => v.length > 0)).toBe(true);
  });
});
