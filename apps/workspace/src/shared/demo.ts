import { addDays } from "@study/workspace-module";

/**
 * Демо-дані браузерної версії: проєкти й задачі відносно «сьогодні». Створюються через ті самі
 * команди `ws.project.add` / `ws.task.add` / `ws.task.complete`, що й з UI, без прямого запису в БД.
 */

export interface DemoProject {
  key: string;
  name: string;
  goal: string;
  status: "active" | "paused" | "done";
}

export interface DemoTask {
  /** `null` — Вхідні. */
  project: string | null;
  title: string;
  priority: 1 | 2 | 3 | 4;
  /** Зсув терміну від сьогодні в днях; `null` — без дати. */
  due: number | null;
  time?: string;
  reminders?: number[];
  repeat?: string;
  checklist?: { text: string; done: boolean }[];
  note?: string;
  status?: "doing";
  /** Виконано в день «сьогодні + done» (≤ 0) о `time` або 18:00. */
  done?: number;
}

export const DEMO_PROJECTS: DemoProject[] = [
  {
    key: "mc",
    name: "Minecraft Rust",
    goal: "Воксельна пісочниця на Rust: світ, мережа, рендер.",
    status: "active",
  },
  {
    key: "room",
    name: "Ремонт кімнати",
    goal: "Закінчити до Нового року і переїхати в кімнату",
    status: "active",
  },
  { key: "en", name: "Англійська B2", goal: "Скласти тест B2 до березня", status: "active" },
  {
    key: "site",
    name: "Особистий сайт",
    goal: "Портфоліо з проєктами й коротким блогом",
    status: "active",
  },
  { key: "guitar", name: "Гітара", goal: "Розібрати 5 пісень на слух", status: "paused" },
  { key: "drive", name: "Права категорії B", goal: "Теорія й практика водіння", status: "paused" },
  { key: "move", name: "Переїзд", goal: "Перевезти речі на нову квартиру", status: "done" },
];

export const DEMO_TASKS: DemoTask[] = [
  // Minecraft Rust
  {
    project: "mc",
    title: "Генерація чанків шумом Перліна",
    priority: 1,
    due: 0,
    time: "20:00",
    reminders: [30, 60],
    status: "doing",
    checklist: [
      { text: "Додати залежність noise", done: true },
      { text: "Функція висоти з 4 октавами", done: true },
      { text: "Кешувати градієнти по seed", done: false },
      { text: "Печери: 3D-шум поверх висоти", done: false },
      { text: "Біоми за температурою", done: false },
    ],
    note: "Октави: 4, lacunarity 2.0. Формат збереження — у [[Формат чанків]], межі чанка — [[Архітектура]].",
  },
  {
    project: "mc",
    title: "Протокол клієнт–сервер: handshake",
    priority: 1,
    due: 1,
    time: "12:00",
    reminders: [30],
  },
  { project: "mc", title: "Налаштувати CI для cargo test", priority: 2, due: -1 },
  {
    project: "mc",
    title: "Серіалізація світу в region-файли",
    priority: 2,
    due: 2,
    time: "19:00",
    reminders: [0],
  },
  {
    project: "mc",
    title: "Освітлення блоків",
    priority: 2,
    due: 4,
    checklist: [
      { text: "Сонячне світло зверху", done: false },
      { text: "Поширення від факелів", done: false },
      { text: "Плавне освітлення вершин", done: false },
    ],
  },
  {
    project: "mc",
    title: "Бенчмарк рендеру чанків",
    priority: 3,
    due: 7,
    time: "18:00",
    reminders: [10],
    repeat: "FREQ=WEEKLY",
  },
  { project: "mc", title: "Greedy meshing для чанків", priority: 3, due: null },
  { project: "mc", title: "Тест: збереження й завантаження світу", priority: 3, due: null },
  { project: "mc", title: "Вибрати формат текстурного атласу", priority: 4, due: null },
  { project: "mc", title: "Налаштувати workspace у Cargo", priority: 3, due: -6, done: -6 },
  { project: "mc", title: "Handshake: специфікація пакетів", priority: 2, due: -5, done: -5 },
  { project: "mc", title: "Камера від першої особи", priority: 2, due: -3, done: -3 },
  { project: "mc", title: "Рендер одного чанка", priority: 1, due: -2, done: -2 },
  { project: "mc", title: "Прототип шуму Перліна", priority: 2, due: -1, done: -1 },

  // Ремонт кімнати
  {
    project: "room",
    title: "Замовити ламінат",
    priority: 2,
    due: 0,
    time: "15:00",
    reminders: [60],
  },
  { project: "room", title: "Купити плінтус і кріплення", priority: 3, due: 2 },
  {
    project: "room",
    title: "Пофарбувати стіни",
    priority: 2,
    due: 5,
    checklist: [
      { text: "Ґрунтовка", done: false },
      { text: "Перший шар", done: false },
      { text: "Другий шар", done: false },
    ],
  },
  { project: "room", title: "Розібрати шафу в коридорі", priority: 4, due: null },
  { project: "room", title: "Зняти старі шпалери", priority: 3, due: -4, done: -4 },
  { project: "room", title: "Вирівняти стіни", priority: 2, due: -2, done: -2 },
  { project: "room", title: "Вибрати колір фарби", priority: 3, due: -1, done: -1 },

  // Англійська B2
  {
    project: "en",
    title: "Повторення слів — 24 картки",
    priority: 4,
    due: 0,
    time: "18:00",
    repeat: "FREQ=DAILY",
  },
  { project: "en", title: "Writing: есе про технології", priority: 2, due: 3 },
  {
    project: "en",
    title: "Listening: BBC 6 Minute English",
    priority: 4,
    due: 1,
    repeat: "FREQ=WEEKLY;BYDAY=MO,WE,FR",
  },
  { project: "en", title: "Пробний тест: Reading", priority: 2, due: 6, time: "10:00" },
  { project: "en", title: "Граматика: Conditionals", priority: 3, due: -4, done: -4 },
  { project: "en", title: "Повторення слів — 30 карток", priority: 4, due: -3, done: -3 },
  { project: "en", title: "Повторення слів — 18 карток", priority: 4, due: -1, done: -1 },

  // Особистий сайт
  { project: "site", title: "Дизайн головної сторінки", priority: 3, due: 3 },
  { project: "site", title: "Налаштувати домен і HTTPS", priority: 2, due: null },
  { project: "site", title: "Стаття про воксельний рушій", priority: 4, due: null },
  { project: "site", title: "Вибрати генератор статичних сайтів", priority: 3, due: -6, done: -6 },

  // На паузі й завершені
  { project: "guitar", title: "Розібрати акорди «Обійми»", priority: 4, due: null },
  { project: "drive", title: "Записатися на практичне заняття", priority: 3, due: null },
  { project: "move", title: "Перевезти речі", priority: 2, due: -20, done: -20 },

  // Вхідні
  { project: null, title: "Оплатити інтернет", priority: 2, due: -1, reminders: [1440] },
  { project: null, title: "Подзвонити мамі", priority: 4, due: 0, time: "20:30", done: 0 },
  { project: null, title: "Ідеї для подарунка Олі", priority: 3, due: null },
];

/** Конкретна дата терміну / виконання для «сьогодні». */
export function demoDate(today: string, offset: number): string {
  return addDays(today, offset);
}
