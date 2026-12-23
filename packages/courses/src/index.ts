import type { Lesson } from "./types";

export * from "./lab";
export { inline, lessonMinutes, parseLesson } from "./parse";
export * from "./progress";
export * from "./types";

/** Курс у списку; самі уроки вантажаться окремим шматком, коли курс відкрили. */
export interface CourseInfo {
  id: string;
  icon: string;
  title: string;
  about: string;
  /** Id уроків по порядку: для прогресу без завантаження тексту. */
  lessons: readonly string[];
  load: () => Promise<Lesson[]>;
}

export const COURSES: readonly CourseInfo[] = [
  {
    id: "llm",
    icon: "memory",
    title: "Як працюють LLM",
    about: "Від токена до відеокарти: архітектура, пам'ять, шари, швидкість.",
    lessons: [
      "next-token",
      "tokens",
      "embeddings",
      "attention",
      "layer",
      "sampling",
      "training",
      "kv-cache",
      "gpu",
      "vram",
      "offload",
      "speed",
      "quantization",
      "moe",
      "limits",
    ],
    load: () => import("./llm").then((m) => m.default),
  },
  {
    id: "electronics",
    icon: "electrical_services",
    title: "Електроніка",
    about: "Від закону Ома до першої програми для Arduino.",
    lessons: [
      "current",
      "ohm",
      "series",
      "led",
      "capacitor",
      "transistor",
      "logic",
      "arduino",
      "bench",
    ],
    load: () => import("./electronics").then((m) => m.default),
  },
  {
    id: "anatomy",
    icon: "accessibility_new",
    title: "Анатомія",
    about: "Кістки, суглоби й м'язи на 3D-тілі, серце, дихання, нерви.",
    lessons: ["skeleton", "spine", "joints", "muscle", "front", "back", "legs", "heart", "nerves"],
    load: () => import("./anatomy").then((m) => m.default),
  },
  {
    id: "psychology",
    icon: "psychology",
    title: "Психологія",
    about: "Увага, пам'ять, звички й помилки мислення: що перевірено й як цим користуватися.",
    lessons: [
      "evidence",
      "attention",
      "working-memory",
      "learning",
      "habits",
      "motivation",
      "stress",
      "biases",
    ],
    load: () => import("./psychology").then((m) => m.default),
  },
];

export const courseById = (id: string) => COURSES.find((c) => c.id === id);
