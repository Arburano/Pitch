import type { TaskView } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import { filterCounts, groupByPriority, isOverdue, matchesFilter, sortTasks } from "./taskList";

let n = 0;
function task(p: Partial<TaskView>): TaskView {
  n++;
  return {
    id: `t${n}`,
    title: `Task ${n}`,
    status: "todo",
    priority: 4,
    dueLocalDate: null,
    dueLocalTime: null,
    sortKey: "",
    createdAt: n,
    reminders: [],
    checklist: [],
    links: [],
    ...p,
  } as TaskView;
}

const today = "2026-12-13";

describe("task list", () => {
  it("filters by due date and status", () => {
    const tasks = [
      task({ dueLocalDate: "2026-12-12" }),
      task({ dueLocalDate: today }),
      task({ dueLocalDate: "2026-12-19" }),
      task({ dueLocalDate: "2026-12-20" }),
      task({}),
      task({ status: "done", dueLocalDate: today }),
      task({ status: "cancelled" }),
    ];
    expect(filterCounts(tasks, today)).toEqual({ all: 5, today: 2, week: 3, noDate: 1, done: 1 });
    expect(matchesFilter(tasks[5] as TaskView, "today", today)).toBe(false);
    expect(isOverdue(tasks[0] as TaskView, today)).toBe(true);
    expect(isOverdue(tasks[1] as TaskView, today)).toBe(false);
  });

  it("sorts by priority, title and manual order and groups by priority", () => {
    const a = task({ title: "Б", priority: 2, sortKey: "b" });
    const b = task({ title: "А", priority: 1, sortKey: "c" });
    const c = task({ title: "В", priority: 2, sortKey: "a", dueLocalDate: today });
    expect(sortTasks([a, b, c], "priority", "uk").map((t) => t.id)).toEqual([b.id, c.id, a.id]);
    expect(sortTasks([a, b, c], "title", "uk").map((t) => t.title)).toEqual(["А", "Б", "В"]);
    expect(sortTasks([a, b, c], "manual", "uk").map((t) => t.id)).toEqual([c.id, a.id, b.id]);
    expect(groupByPriority([a, b, c]).map((g) => [g.priority, g.tasks.length])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });
});
