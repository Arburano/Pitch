import type { TaskView } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import { draftFromTask, savePlan } from "./taskForm";

const prev = {
  id: "t1",
  title: "Чанки",
  projectId: "p1",
  status: "todo",
  priority: 4,
  dueLocalDate: "2026-12-13",
  dueLocalTime: "20:00",
  reminders: [30],
  repeatRule: "FREQ=WEEKLY",
  checklist: [{ id: "c1", text: "a", done: false }],
  noteMd: null,
  links: [{ kind: "note", ref: "A/Формат чанків.md", title: "Формат чанків" }],
} as unknown as TaskView;

describe("savePlan", () => {
  it("sends links only when they changed", () => {
    const d = draftFromTask(prev);
    d.links.push({ kind: "note", ref: "A/Архітектура.md", title: "Архітектура" });
    expect(savePlan(prev, d).update).toEqual({ id: "t1", links: d.links });
    d.links = d.links.slice(1);
    expect(savePlan(prev, d).update?.links).toEqual([
      { kind: "note", ref: "A/Архітектура.md", title: "Архітектура" },
    ]);
  });

  it("sends nothing for an untouched draft", () => {
    expect(savePlan(prev, draftFromTask(prev))).toEqual({ update: null, move: null, status: null });
  });

  it("sends only changed fields, a move and a status step", () => {
    const d = draftFromTask(prev);
    d.priority = 1;
    d.reminders = [0, 30];
    d.projectId = null;
    d.status = "done";
    d.checklist[0] = { id: "c1", text: "a", done: true };
    expect(savePlan(prev, d)).toEqual({
      update: {
        id: "t1",
        priority: 1,
        reminders: [0, 30],
        checklist: [{ id: "c1", text: "a", done: true }],
      },
      move: { id: "t1", projectId: null },
      status: "complete",
    });
  });

  it("clearing the date also clears the time and the repeat", () => {
    const d = draftFromTask(prev);
    d.dueDate = null;
    expect(savePlan(prev, d).update).toEqual({
      id: "t1",
      dueDate: null,
      dueTime: null,
      repeat: null,
    });
  });

  it("reopens a done task and keeps the in-progress status", () => {
    const done = { ...prev, status: "done" } as TaskView;
    const d = draftFromTask(done);
    d.status = "doing";
    expect(savePlan(done, d)).toEqual({
      update: { id: "t1", status: "doing" },
      move: null,
      status: "reopen",
    });
  });
});
