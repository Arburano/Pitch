import type { ProjectWithStats, TaskView } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import {
  boardColumn,
  boardColumns,
  boardMove,
  filterProjects,
  nameFromTag,
  projectIcon,
  reorderTarget,
  subtaskCounts,
  topLevel,
} from "./board";

let n = 0;
function task(p: Partial<TaskView>): TaskView {
  n++;
  return {
    id: `t${n}`,
    title: `Task ${n}`,
    status: "todo",
    priority: 4,
    parentId: null,
    dueLocalDate: null,
    dueLocalTime: null,
    sortKey: "",
    createdAt: n,
    completedAt: null,
    reminders: [],
    checklist: [],
    links: [],
    ...p,
  } as TaskView;
}

const today = "2026-12-13";

describe("board", () => {
  it("puts tasks into Now / Next / Later / Done", () => {
    expect(boardColumn(task({ status: "doing" }), today)).toBe("now");
    expect(boardColumn(task({ dueLocalDate: "2026-12-19" }), today)).toBe("next");
    expect(boardColumn(task({ dueLocalDate: "2026-12-01" }), today)).toBe("next");
    expect(boardColumn(task({ dueLocalDate: "2026-12-20" }), today)).toBe("later");
    expect(boardColumn(task({ priority: 1 }), today)).toBe("next");
    expect(boardColumn(task({}), today)).toBe("later");
    expect(boardColumn(task({ status: "done" }), today)).toBe("done");
    expect(boardColumn(task({ status: "cancelled" }), today)).toBeNull();
  });

  it("keeps only the last 20 done tasks, newest first", () => {
    const done = Array.from({ length: 25 }, (_, i) => task({ status: "done", completedAt: i }));
    const cols = boardColumns(done, today);
    expect(cols.done).toHaveLength(20);
    expect(cols.done[0]?.completedAt).toBe(24);
  });

  it("plans moves between columns", () => {
    expect(boardMove(task({}), "now")).toEqual({ reopen: false, status: "doing", complete: false });
    expect(boardMove(task({ status: "doing" }), "later")).toEqual({
      reopen: false,
      status: "todo",
      complete: false,
    });
    expect(boardMove(task({ status: "done" }), "now")).toEqual({
      reopen: true,
      status: "doing",
      complete: false,
    });
    expect(boardMove(task({ status: "done" }), "next")).toEqual({
      reopen: true,
      status: null,
      complete: false,
    });
    expect(boardMove(task({}), "done")).toEqual({ reopen: false, status: null, complete: true });
    expect(boardMove(task({}), "next")).toBeNull();
  });
});

describe("subtasks in lists", () => {
  it("hides subtasks of listed parents and counts them", () => {
    const parent = task({});
    const s1 = task({ parentId: parent.id, status: "done" });
    const s2 = task({ parentId: parent.id });
    const gone = task({ parentId: parent.id, status: "cancelled" });
    const orphan = task({ parentId: "elsewhere" });
    expect(topLevel([parent, s1, s2, gone, orphan]).map((t) => t.id)).toEqual([
      parent.id,
      orphan.id,
    ]);
    expect(subtaskCounts([parent, s1, s2, gone]).get(parent.id)).toEqual({ done: 1, total: 2 });
  });
});

describe("reorderTarget", () => {
  const ids = ["a", "b", "c", "d"];
  it("names the neighbour below, or above at the end", () => {
    expect(reorderTarget(ids, "d", 0)).toEqual({ before: "a" });
    expect(reorderTarget(ids, "a", 3)).toEqual({ after: "d" });
    expect(reorderTarget(ids, "a", 1)).toEqual({ before: "c" });
    expect(reorderTarget(ids, "b", 1)).toBeNull();
  });
});

describe("projects list", () => {
  const p = (x: Partial<ProjectWithStats>) =>
    ({ id: x.name, goal: null, dueDate: null, lastActivityAt: 0, ...x }) as ProjectWithStats;
  const all = [
    p({ name: "Ремонт", dueDate: "2027-01-10", lastActivityAt: 5 }),
    p({ name: "Англійська", goal: "Тест B2", lastActivityAt: 9 }),
    p({ name: "Minecraft Rust", dueDate: "2026-12-31", lastActivityAt: 1 }),
  ];
  it("searches name and goal, sorts by activity, deadline, name", () => {
    expect(filterProjects(all, "b2", "name", "uk").map((x) => x.name)).toEqual(["Англійська"]);
    expect(filterProjects(all, "", "activity", "uk").map((x) => x.name)).toEqual([
      "Англійська",
      "Ремонт",
      "Minecraft Rust",
    ]);
    expect(filterProjects(all, "", "due", "uk").map((x) => x.name)).toEqual([
      "Minecraft Rust",
      "Ремонт",
      "Англійська",
    ]);
  });

  it("derives a name from a #tag and guards icons", () => {
    expect(nameFromTag("minecraft-rust-2")).toBe("Minecraft rust 2");
    expect(projectIcon("code")).toBe("code");
    expect(projectIcon("<script>")).toBe("folder");
    expect(projectIcon(null)).toBe("folder");
  });
});
