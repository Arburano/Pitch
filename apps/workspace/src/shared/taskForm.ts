import type { ChecklistItem, TaskLink, TaskView } from "@study/workspace-module";

/** Стан форми задачі (шторка / панель). */
export interface TaskDraft {
  title: string;
  projectId: string | null;
  status: "todo" | "doing" | "done";
  priority: number;
  dueDate: string | null;
  dueTime: string | null;
  reminders: number[];
  repeat: string | null;
  /** Оцінка часу, хв. */
  estimateMin: number | null;
  checklist: ChecklistItem[];
  note: string;
  /** Зв'язки (`links_json`): нотатки (`kind: note`, `ref` — шлях у сховищі) та інше. */
  links: TaskLink[];
}

export function draftFromTask(t: TaskView): TaskDraft {
  return {
    title: t.title,
    projectId: t.projectId,
    status: t.status === "done" ? "done" : t.status === "doing" ? "doing" : "todo",
    priority: t.priority,
    dueDate: t.dueLocalDate,
    dueTime: t.dueLocalTime,
    reminders: [...t.reminders],
    repeat: t.repeatRule,
    estimateMin: t.estimateMin ?? null,
    checklist: t.checklist.map((c) => ({ ...c })),
    note: t.noteMd ?? "",
    links: t.links.map((l) => ({ ...l })),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Кроки збереження: `ws.task.update` (лише змінене), `ws.task.move`, complete / reopen. */
export interface SavePlan {
  update: Record<string, unknown> | null;
  move: { id: string; projectId: string | null } | null;
  status: "complete" | "reopen" | null;
}

export function savePlan(prev: TaskView, d: TaskDraft): SavePlan {
  const base = draftFromTask(prev);
  const patch: Record<string, unknown> = {};
  const title = d.title.trim();
  if (title && title !== base.title) patch.title = title;
  if (d.priority !== base.priority) patch.priority = d.priority;
  const note = d.note.trim() ? d.note : null;
  if (note !== prev.noteMd) patch.note = note;
  if (d.dueDate !== base.dueDate) patch.dueDate = d.dueDate;
  // Без дати часу немає; зміна часу без зміни дати лишає пояс задачі.
  const time = d.dueDate ? d.dueTime : null;
  if (time !== base.dueTime) patch.dueTime = time;
  if (!same(d.reminders, base.reminders)) patch.reminders = d.reminders;
  // Повторювана задача без дати недопустима: зняти дату = зняти й повтор.
  const repeat = d.dueDate === null && base.dueDate !== null ? null : d.repeat;
  if (repeat !== base.repeat) patch.repeat = repeat;
  if (d.estimateMin !== base.estimateMin) patch.estimateMin = d.estimateMin;
  if (!same(d.checklist, base.checklist)) patch.checklist = d.checklist;
  if (!same(d.links, base.links)) patch.links = d.links;
  const wantsOpen = d.status !== "done";
  if (wantsOpen && d.status !== base.status && base.status !== "done") patch.status = d.status;
  if (wantsOpen && base.status === "done" && d.status === "doing") patch.status = "doing";
  return {
    update: Object.keys(patch).length ? { id: prev.id, ...patch } : null,
    move: d.projectId !== base.projectId ? { id: prev.id, projectId: d.projectId } : null,
    status:
      d.status === "done" && base.status !== "done"
        ? "complete"
        : d.status !== "done" && base.status === "done"
          ? "reopen"
          : null,
  };
}
