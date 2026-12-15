import {
  addDays,
  compareTasks,
  type ProjectWithStats,
  type TaskView,
} from "@study/workspace-module";

/**
 * Дошка проєкту: «Зараз» — у роботі; «Далі» — відкриті з терміном до 7 днів (включно з
 * простроченими) або P1; «Згодом» — решта відкритих; «Готово» — останні 20 виконаних.
 */
export const BOARD_COLUMNS = ["now", "next", "later", "done"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export const DONE_LIMIT = 20;

/** Колонка задачі; скасовані на дошці не показуються (`null`). */
export function boardColumn(t: TaskView, today: string): BoardColumn | null {
  if (t.status === "doing") return "now";
  if (t.status === "done") return "done";
  if (t.status !== "todo") return null;
  const soon = t.dueLocalDate !== null && t.dueLocalDate <= addDays(today, 6);
  return soon || t.priority === 1 ? "next" : "later";
}

export function boardColumns(tasks: TaskView[], today: string): Record<BoardColumn, TaskView[]> {
  const out: Record<BoardColumn, TaskView[]> = { now: [], next: [], later: [], done: [] };
  for (const t of tasks) {
    const c = boardColumn(t, today);
    if (c) out[c].push(t);
  }
  for (const c of ["now", "next", "later"] as const)
    out[c].sort((a, b) => compareTasks(a, b, "due"));
  out.done = out.done
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0) || a.id.localeCompare(b.id))
    .slice(0, DONE_LIMIT);
  return out;
}

/** Що змінити, щоб задача потрапила в колонку. «Далі» й «Згодом» — обидві статус todo. */
export interface BoardMove {
  /** Спершу повернути виконану. */
  reopen: boolean;
  /** Новий статус через `ws.task.update` (null — не змінювати). */
  status: "todo" | "doing" | null;
  /** Виконати через `ws.task.complete`. */
  complete: boolean;
}

export function boardMove(t: TaskView, to: BoardColumn): BoardMove | null {
  if (t.status === "cancelled") return null;
  const done = t.status === "done";
  switch (to) {
    case "done":
      return done ? null : { reopen: false, status: null, complete: true };
    case "now":
      return t.status === "doing" ? null : { reopen: done, status: "doing", complete: false };
    default:
      if (t.status === "todo") return null;
      // reopen повертає todo; з «Зараз» — явно todo.
      return { reopen: done, status: done ? null : "todo", complete: false };
  }
}

/** Задачі верхнього рівня списку: підзадачі ховаються, якщо їхній батько теж у списку. */
export function topLevel(tasks: TaskView[]): TaskView[] {
  const ids = new Set(tasks.map((t) => t.id));
  return tasks.filter((t) => !t.parentId || !ids.has(t.parentId));
}

/** Лічильники підзадач (без скасованих) за id батька. */
export function subtaskCounts(tasks: TaskView[]): Map<string, { done: number; total: number }> {
  const out = new Map<string, { done: number; total: number }>();
  for (const t of tasks) {
    if (!t.parentId || t.status === "cancelled") continue;
    const c = out.get(t.parentId) ?? { done: 0, total: 0 };
    c.total++;
    if (t.status === "done") c.done++;
    out.set(t.parentId, c);
  }
  return out;
}

/**
 * Куди поставити задачу `id` у видимому списку, щоб вона опинилась на позиції `index`
 * (індекс у списку без неї): `before` — сусід знизу, `after` — сусід згори.
 */
export function reorderTarget(
  ids: string[],
  id: string,
  index: number,
): { after: string } | { before: string } | null {
  const from = ids.indexOf(id);
  const rest = ids.filter((x) => x !== id);
  const at = Math.max(0, Math.min(index, rest.length));
  if (from === at) return null;
  const below = rest[at];
  if (below !== undefined) return { before: below };
  const above = rest[at - 1];
  return above !== undefined ? { after: above } : null;
}

export const PROJECT_SORTS = ["activity", "due", "name"] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number];

/** Пошук (назва й мета, без регістру) і сортування списку проєктів. */
export function filterProjects(
  projects: ProjectWithStats[],
  q: string,
  sort: ProjectSort,
  locale: string,
): ProjectWithStats[] {
  const needle = q.trim().toLocaleLowerCase();
  const out = needle
    ? projects.filter((p) => `${p.name}\n${p.goal ?? ""}`.toLocaleLowerCase().includes(needle))
    : [...projects];
  const byName = (a: ProjectWithStats, b: ProjectWithStats) =>
    a.name.localeCompare(b.name, locale) || a.id.localeCompare(b.id);
  switch (sort) {
    case "activity":
      return out.sort((a, b) => b.lastActivityAt - a.lastActivityAt || byName(a, b));
    case "due":
      return out.sort((a, b) => {
        if (a.dueDate !== b.dueDate) {
          if (!a.dueDate) return 1;
          if (!b.dueDate) return -1;
          return a.dueDate < b.dueDate ? -1 : 1;
        }
        return byName(a, b);
      });
    case "name":
      return out.sort(byName);
  }
}

/** Монохромні лінійні іконки проєкту (Material Symbols Outlined). */
export const PROJECT_ICONS = [
  "folder",
  "code",
  "sports_esports",
  "home",
  "school",
  "translate",
  "fitness_center",
  "flight",
  "palette",
  "music_note",
  "menu_book",
  "work",
  "science",
  "construction",
  "favorite",
  "rocket_launch",
] as const;

/** Іконка для показу: лише з набору (агент міг записати будь-що), інакше — тека. */
export const projectIcon = (icon: string | null | undefined) =>
  icon && (PROJECT_ICONS as readonly string[]).includes(icon) ? icon : "folder";

/** Назва проєкту з невідомого #тегу: `minecraft-rust-2` → `Minecraft rust 2`. */
export function nameFromTag(tag: string): string {
  const s = tag.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? s[0]?.toLocaleUpperCase() + s.slice(1) : s;
}
