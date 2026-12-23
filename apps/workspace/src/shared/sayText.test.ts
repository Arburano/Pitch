import type { ProjectWithStats, TaskView, TodayResult } from "@study/workspace-module";
import { describe, expect, it } from "vitest";
import type { TFunction } from "../i18n";
import { en } from "../i18n/en";
import { uk } from "../i18n/uk";
import { counted, firstTask, lateProject, projectSay, todaySay } from "./sayText";

const translate =
  (messages: Record<string, string>): TFunction =>
  (key, vars) =>
    (messages[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ""));
const tuk = translate(uk);
const ten = translate(en);

const task = (title: string, x: Partial<TaskView> = {}) =>
  ({ title, priority: 3, estimateMin: null, ...x }) as TaskView;
const day = (x: Partial<TodayResult>) =>
  ({ overdue: [], today: [], noDate: [], done: [], ...x }) as unknown as TodayResult;

describe("counted", () => {
  it("picks the Ukrainian plural form", () => {
    const f = (n: number) => counted("say.tasks", n, "uk", tuk);
    expect([1, 2, 5, 11, 21, 22].map(f)).toEqual([
      "1 задача",
      "2 задачі",
      "5 задач",
      "11 задач",
      "21 задача",
      "22 задачі",
    ]);
    expect(counted("say.tasks", 1, "en", ten)).toBe("1 task");
    expect(counted("say.tasks", 3, "en", ten)).toBe("3 tasks");
  });
});

describe("todaySay", () => {
  it("starts with the quickest overdue task", () => {
    const data = day({
      overdue: [
        task("Налаштувати CI", { estimateMin: 30, priority: 1 }),
        task("Оплатити інтернет", { estimateMin: 5 }),
      ],
      today: [task("a"), task("b"), task("c"), task("d")],
    });
    expect(todaySay(data, "uk", tuk)).toBe(
      "Сьогодні 4 задачі та 2 прострочені. Почни з «Оплатити інтернет»: це 5 хв.",
    );
  });

  it("uses the time similar tasks took when there is no estimate", () => {
    const data = day({
      overdue: [
        task("Налаштувати CI", { id: "ci", estimateMin: 25 }),
        task("Оплатити інтернет", { id: "net" }),
        task("Есе", { id: "essay", priority: 1 }),
      ],
    });
    // Без оцінки й історії — як у планера, 30 хв, а не в кінець списку.
    expect(firstTask(data)?.title).toBe("Налаштувати CI");
    expect(todaySay(data, "uk", tuk, new Map([["net", 10]]))).toBe(
      "На сьогодні нічого, але є 3 прострочені. Почни з «Оплатити інтернет»: схожі задачі займали близько 10 хв.",
    );
  });

  it("falls back to the most important task of the day", () => {
    const data = day({ today: [task("Урок"), task("Чанки", { priority: 1 })] });
    expect(firstTask(data)?.title).toBe("Чанки");
    expect(todaySay(data, "uk", tuk)).toBe("Сьогодні 2 задачі. Почни з «Чанки».");
  });

  it("offers undated tasks on a free day and is silent when there is nothing", () => {
    expect(todaySay(day({ noDate: [task("x")] }), "uk", tuk)).toBe(uk["say.today.free"]);
    expect(todaySay(day({}), "uk", tuk)).toBeNull();
  });
});

describe("lateProject", () => {
  const p = (name: string, dueDate: string | null, status = "active") =>
    ({ name, dueDate, status }) as ProjectWithStats;

  it("finds the active project that is overdue the longest", () => {
    const list = [
      p("Курси", "2026-12-20"),
      p("Сайт", "2026-12-10"),
      p("Гітара", "2026-11-01", "paused"),
      p("Ремонт", "2026-12-22"),
      p("Без дати", null),
    ];
    const late = lateProject(list, "2026-12-22");
    expect(late?.name).toBe("Сайт");
    expect(late && projectSay(late, "2027-01-05", "uk", tuk)).toMatch(/^Дедлайн «Сайт» минув 10 /);
    expect(lateProject(list, "2026-12-10")).toBeNull();
  });
});
