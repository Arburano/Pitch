/** Інтерактив усередині уроку; малює його `features/courses/demos` у додатку. */
export const DEMOS = [
  "tokens",
  "vectors",
  "attention",
  "sampling",
  "kv",
  "gpu",
  "vram",
  "quant",
  "ohm",
  "divider",
  "led",
  "rc",
  "pwm",
  "gates",
  "body-skeleton",
  "body-spine",
  "body-elbow",
  "body-front",
  "body-back",
  "body-legs",
  "body-core",
  "forgetting",
  "chunks",
] as const;
export type DemoId = (typeof DEMOS)[number];

export type Block =
  | { type: "h" | "p" | "note" | "formula"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] }
  | { type: "demo"; id: DemoId };

export interface Question {
  q: string;
  options: string[];
  /** Номер правильного варіанта. */
  answer: number;
  why: string;
}

export interface CourseCard {
  front: string;
  back: string;
}

export interface Lesson {
  id: string;
  title: string;
  blocks: Block[];
  quiz: Question[];
  cards: CourseCard[];
}
