import type { ProjectWithStats, TaskView, TodayResult } from "@study/workspace-module";
import type { Locale, MessageKey, TFunction } from "../i18n";
import { dayMonth } from "./format";

/** Слова Іскри збираються з даних на пристрої, без моделі: працюють офлайн і без ключа. */

type Counted = "say.tasks" | "say.late" | "review.of";

/** Форма за числом: «1 задача», «2 задачі», «5 задач». */
export function counted(key: Counted, n: number, locale: Locale, t: TFunction): string {
  const form = new Intl.PluralRules(locale).select(n);
  const suffix = form === "one" || form === "few" ? form : "many";
  return t(`${key}.${suffix}` as MessageKey, { n });
}

/** Хвилини за схожими задачами (`ws.task.estimates`) за id задачі без власної оцінки. */
export type Guesses = ReadonlyMap<string, number>;
const NO_GUESSES: Guesses = new Map();
/** Стільки ж відводить задачі без оцінки планер дня. */
const DEFAULT_MIN = 30;

/** З чого почати: прострочене, що забере найменше часу, інакше найважливіше на сьогодні. */
export function firstTask(
  data: Pick<TodayResult, "overdue" | "today">,
  guesses: Guesses = NO_GUESSES,
): TaskView | null {
  const quick = (x: TaskView) => x.estimateMin ?? guesses.get(x.id) ?? DEFAULT_MIN;
  const late = [...data.overdue].sort((a, b) =>
    quick(a) === quick(b) ? a.priority - b.priority : quick(a) - quick(b),
  );
  const today = [...data.today].sort((a, b) => a.priority - b.priority);
  return late[0] ?? today[0] ?? null;
}

/** «Сьогодні 4 задачі та 2 прострочені. Почни з «Оплатити інтернет».» або `null` — мовчить. */
export function todaySay(
  data: TodayResult,
  locale: Locale,
  t: TFunction,
  guesses: Guesses = NO_GUESSES,
): string | null {
  const today = data.today.length;
  const late = data.overdue.length;
  const first = firstTask(data, guesses);
  if (!first) return data.noDate.length > 0 ? t("say.today.free") : null;
  const tasks = counted("say.tasks", today, locale, t);
  const overdue = counted("say.late", late, locale, t);
  const state =
    today && late
      ? t("say.today.both", { tasks, late: overdue })
      : today
        ? t("say.today.tasks", { tasks })
        : t("say.today.late", { late: overdue });
  const guess = guesses.get(first.id);
  const start = first.estimateMin
    ? t("say.today.startMin", { title: first.title, n: first.estimateMin })
    : guess
      ? t("say.today.startLike", { title: first.title, n: guess })
      : t("say.today.start", { title: first.title });
  return `${state} ${start}`;
}

/** Активний проєкт, у якого найдавніше минув дедлайн. */
export function lateProject(projects: ProjectWithStats[], today: string): ProjectWithStats | null {
  return (
    projects
      .filter((p) => p.status === "active" && p.dueDate !== null && p.dueDate < today)
      .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))[0] ?? null
  );
}

export const projectSay = (p: ProjectWithStats, next: string, locale: Locale, t: TFunction) =>
  t("say.project", {
    name: p.name,
    date: dayMonth(p.dueDate ?? next, locale),
    next: dayMonth(next, locale),
  });
