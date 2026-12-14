import { addDays, compareTasks, type TaskView } from "@study/workspace-module";

export const FILTERS = ["all", "today", "week", "noDate", "done"] as const;
export type TaskFilter = (typeof FILTERS)[number];
export const SORTS = ["priority", "due", "title", "manual"] as const;
export type TaskSortUi = (typeof SORTS)[number];

export const isOpen = (t: Pick<TaskView, "status">) => t.status === "todo" || t.status === "doing";

/** Чи підходить задача під фільтр вкладки «Задачі» проєкту. */
export function matchesFilter(t: TaskView, filter: TaskFilter, today: string): boolean {
  if (filter === "done") return t.status === "done";
  if (!isOpen(t)) return false;
  switch (filter) {
    case "all":
      return true;
    case "today":
      return t.dueLocalDate !== null && t.dueLocalDate <= today;
    case "week":
      return t.dueLocalDate !== null && t.dueLocalDate <= addDays(today, 6);
    case "noDate":
      return t.dueLocalDate === null;
  }
}

export function filterCounts(tasks: TaskView[], today: string): Record<TaskFilter, number> {
  return Object.fromEntries(
    FILTERS.map((f) => [f, tasks.filter((t) => matchesFilter(t, f, today)).length]),
  ) as Record<TaskFilter, number>;
}

/** Сортування списку: «Вручну» — за sort_key, далі за створенням. */
export function sortTasks(tasks: TaskView[], sort: TaskSortUi, locale: string): TaskView[] {
  const out = [...tasks];
  switch (sort) {
    case "priority":
      return out.sort((a, b) => compareTasks(a, b, "priority"));
    case "due":
      return out.sort((a, b) => compareTasks(a, b, "due"));
    case "title":
      return out.sort((a, b) => a.title.localeCompare(b.title, locale) || a.id.localeCompare(b.id));
    case "manual":
      return out.sort(
        (a, b) =>
          a.sortKey.localeCompare(b.sortKey) ||
          a.createdAt - b.createdAt ||
          a.id.localeCompare(b.id),
      );
  }
}

/** Групи за пріоритетом (P1 → P4), лише непорожні. */
export function groupByPriority(tasks: TaskView[]): { priority: number; tasks: TaskView[] }[] {
  return [1, 2, 3, 4]
    .map((priority) => ({ priority, tasks: tasks.filter((t) => t.priority === priority) }))
    .filter((g) => g.tasks.length > 0);
}

/** Задача прострочена: відкрита й термін раніше за сьогодні. */
export const isOverdue = (t: TaskView, today: string) =>
  isOpen(t) && t.dueLocalDate !== null && t.dueLocalDate < today;
