import type { TaskView } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import type { TFunction } from "../i18n";
import { uk } from "../i18n/uk";
import {
  composeInput,
  eveningContext,
  eveningDue,
  eveningNotes,
  eveningPicks,
  eveningSay,
  inboxNotes,
} from "./evening";
import { eveningText } from "./shadeDay";

const t: TFunction = (key, params) =>
  uk[key].replace(/\{(\w+)\}/g, (_, n: string) => String(params?.[n] ?? `{${n}}`));
const TZ = "Europe/Kyiv";
const D = "2026-12-21";
const NEXT = "2026-12-22";
const at = (time: string, date = D) => Date.parse(`${date}T${time}:00+02:00`);

const task = (id: string, x: Partial<TaskView> = {}) =>
  ({
    id,
    title: `Task ${id}`,
    parentId: null,
    projectId: null,
    status: "todo",
    priority: 4,
    planDate: null,
    planTime: null,
    dueLocalDate: null,
    dueLocalTime: null,
    createdAt: 0,
    ...x,
  }) as TaskView;

const meeting = task("meeting", { dueLocalDate: NEXT, dueLocalTime: "10:00" });
const today = task("today", { planDate: D });
const old = task("old", { dueLocalDate: "2026-12-18" });
const idea = task("idea");
const urgent = task("urgent", { priority: 1 });
const review = {
  date: D,
  target: NEXT,
  skipped: [] as string[],
  tomorrow: [meeting],
  left: [today, old],
  inbox: [urgent, idea],
};

describe("eveningDue", () => {
  it("starts at the chosen time and ends at midnight", () => {
    expect(eveningDue(at("21:29"), "21:30", TZ)).toBeNull();
    expect(eveningDue(at("21:30"), "21:30", TZ)).toBe(D);
    expect(eveningDue(at("00:10", NEXT), "21:30", TZ)).toBeNull();
  });
});

describe("eveningNotes", () => {
  it("lists tomorrow, unfinished and inbox tasks for every evening ahead", () => {
    const days = [
      { date: D, skipped: [] },
      { date: NEXT, skipped: [{ taskId: "none" }] },
    ];
    const tasks = [meeting, today, old, idea, urgent];
    const notes = eveningNotes({
      days,
      tasks,
      notes: 3,
      time: "21:30",
      timeZone: TZ,
      now: at("12:00"),
      t,
    });
    expect(notes.map((n) => [n.date, n.at])).toEqual([
      [D, at("21:30")],
      [NEXT, at("21:30", NEXT)],
    ]);
    const [first, second] = notes.map(eveningText);
    expect(first?.text).toBe("на завтра 1 · не зроблено 2 · у «Вхідних» 2");
    expect(first?.lines).toEqual([
      "На завтра (1): 10:00 Task meeting",
      "Не зроблено (2): Task today, Task old",
      "Вхідні (2): Task urgent, Task idea",
      "Нотаток у «Вхідних»: 3",
    ]);
    // Застосунок наступного дня не відкривали: завтрашня зустріч уже серед незробленого.
    expect(second?.lines[0]).toBe("На завтра ще нічого немає");
    expect(second?.lines[1]).toContain("Task meeting");
    // Час сьогоднішнього вечора минув — лишається завтрашній.
    const late = { days, tasks, notes: 0, time: "21:30", timeZone: TZ, now: at("21:30"), t };
    expect(eveningNotes(late).map((n) => n.date)).toEqual([NEXT]);
  });
});

describe("eveningSay", () => {
  it("says what there is to plan from", () => {
    expect(eveningSay(review, 0, D, "uk", t)).toBe(
      "Час скласти план на завтра. На завтра вже є 1 задача, не зроблено — 2, у «Вхідних» — 2. Познач, що беремо, і я розкладу за часом.",
    );
    const none = { ...review, tomorrow: [], left: [], inbox: [] };
    expect(eveningSay(none, 0, D, "uk", t)).toBe(
      "Час скласти план на завтра. На завтра ще нічого немає. Додай задачу або напиши мені, що маєш зробити.",
    );
    // Відкрито після півночі.
    expect(eveningSay(review, 2, D, "uk", t)).toContain("у «Вхідних» — 2, нотаток там — 2.");
    expect(eveningSay(none, 0, NEXT, "uk", t)).toContain("план на сьогодні");
  });

  it("gives the model ids to act on", () => {
    const text = eveningContext(review, { folder: "Вхідні", count: 2 });
    expect(text).toContain('Inbox notes: 2 (notes.list {folder: "Вхідні"})');
    expect(text).toContain(`Already on ${NEXT}: "Task meeting" (id meeting, P4)`);
    expect(text).toContain(`to: "${NEXT}"`);
  });
});

it("does not count the task mirror as a note", () => {
  const notes = [{ path: "Вхідні/Ідея.md" }, { path: "Вхідні/Задачі.md" }];
  expect(inboxNotes(notes)).toEqual([{ path: "Вхідні/Ідея.md" }]);
});

describe("picks", () => {
  it("starts with tomorrow and today's unfinished tasks", () => {
    expect([...eveningPicks(review)]).toEqual(["meeting", "today"]);
    expect([...eveningPicks({ ...review, skipped: ["today"] })]).toEqual(["meeting"]);
  });

  it("drops what the planner would otherwise add by itself", () => {
    expect(composeInput(review, new Set(["meeting", "today"]))).toEqual({
      date: NEXT,
      add: ["meeting", "today"],
      drop: ["old", "urgent"],
    });
  });
});
