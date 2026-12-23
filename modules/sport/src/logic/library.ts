// Бібліотека вправ: типи даних modules/sport/data/*.json і чистий пошук.
// Дані генерує scripts/build-exercises.mjs (free-exercise-db, Unlicense, без фото);
// українські назви, підказки й синоніми — modules/sport/data/uk.json.

/** Групи мʼязів UI = ідентифікатори `data-muscle` на карті тіла (docs/sport/PLAN.md). */
export const MUSCLE_GROUPS = [
  "chest",
  "lats",
  "traps",
  "lowerback",
  "delts",
  "biceps",
  "triceps",
  "forearms",
  "abs",
  "obliques",
  "quads",
  "hamstrings",
  "glutes",
  "adductors",
  "calves",
] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

/** Обладнання так, як воно записане у free-exercise-db. */
export const EQUIPMENT = [
  "body only",
  "barbell",
  "dumbbell",
  "cable",
  "machine",
  "kettlebells",
  "bands",
  "medicine ball",
  "exercise ball",
  "foam roll",
  "e-z curl bar",
  "other",
] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export type ExerciseMode = "reps" | "time" | "distance";

/** Запис modules/sport/data/exercises.json. */
export interface LibraryExercise {
  key: string;
  name: string;
  force: "push" | "pull" | "static" | null;
  level: "beginner" | "intermediate" | "expert";
  mechanic: "compound" | "isolation" | null;
  equipment: string | null;
  category: string;
  primary: MuscleGroup[];
  secondary: MuscleGroup[];
  mode: ExerciseMode;
}

/** Значення modules/sport/data/uk.json (ключ — `fedb:<id>`). */
export interface ExerciseUk {
  name_uk: string;
  cue_uk: string;
  aliases?: string[];
}
export type UkNames = Record<string, ExerciseUk>;

/** Мінімум, потрібний пошуку: бібліотечні й власні вправи. */
export interface SearchableExercise {
  key: string;
  name: string;
  nameUk?: string | null;
  aliases?: readonly string[];
  primary: readonly MuscleGroup[];
  secondary?: readonly MuscleGroup[];
  equipment: string | null;
}

export interface LibraryEntry extends LibraryExercise {
  nameUk: string | null;
  cueUk: string | null;
  aliases: string[];
}

/** Поєднує бібліотеку з українськими назвами. */
export function withUk(exercises: readonly LibraryExercise[], uk: UkNames): LibraryEntry[] {
  return exercises.map((e) => {
    const u = uk[e.key];
    return {
      ...e,
      nameUk: u?.name_uk ?? null,
      cueUk: u?.cue_uk ?? null,
      aliases: u?.aliases ? [...u.aliases] : [],
    };
  });
}

/**
 * Текст для порівняння: без діакритики (é → e, ї → і, й → и), регістру й апострофів,
 * розділові знаки й дефіси — пробіл.
 */
export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’ʼ`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Сила збігу: 4 — точний, 3 — префікс, 2 — початок слова, 1 — підрядок, 0.5 — усі слова в будь-якому порядку. */
export function matchScore(text: string, query: string): number {
  const t = normalizeText(text);
  const q = normalizeText(query);
  if (!q || !t) return 0;
  if (t === q) return 4;
  if (t.startsWith(q)) return 3;
  if (` ${t}`.includes(` ${q}`)) return 2;
  if (t.includes(q)) return 1;
  const compactQ = q.replace(/ /g, "");
  if (compactQ.length >= 3 && t.replace(/ /g, "").includes(compactQ)) return 1;
  const tokens = q.split(" ");
  if (tokens.length > 1 && tokens.every((w) => t.includes(w))) return 0.5;
  return 0;
}

export interface SearchOptions {
  /** Одна чи кілька груп; збіг — якщо вправа має хоч одну з них. */
  muscle?: MuscleGroup | readonly MuscleGroup[];
  /** Чи враховувати допоміжні мʼязи у фільтрі (типово лише основні). */
  includeSecondary?: boolean;
  equipment?: string | readonly string[];
  limit?: number;
}

function asList<T>(value: T | readonly T[] | undefined): readonly T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value as T];
}

/**
 * Пошук англійською й українською назвою та синонімами з фільтрами за мʼязами й обладнанням.
 * Порядок: точний збіг > префікс > початок слова > підрядок > слова врозкид; за рівності —
 * коротша назва, потім ключ. Порожній запит лишає вхідний порядок (лише фільтри).
 */
export function searchExercises<T extends SearchableExercise>(
  items: readonly T[],
  query: string,
  options: SearchOptions = {},
): T[] {
  const muscles = asList(options.muscle);
  const equipment = asList(options.equipment);
  const filtered = items.filter((item) => {
    if (muscles.length > 0) {
      const groups = options.includeSecondary
        ? [...item.primary, ...(item.secondary ?? [])]
        : item.primary;
      if (!muscles.some((m) => groups.includes(m))) return false;
    }
    if (equipment.length > 0 && (item.equipment === null || !equipment.includes(item.equipment))) {
      return false;
    }
    return true;
  });

  let result: T[];
  if (!normalizeText(query)) {
    result = filtered;
  } else {
    const scored: { item: T; score: number; length: number }[] = [];
    for (const item of filtered) {
      let score = 0;
      let length = Number.POSITIVE_INFINITY;
      for (const field of [item.name, item.nameUk, ...(item.aliases ?? [])]) {
        if (!field) continue;
        const s = matchScore(field, query);
        if (s > score || (s === score && s > 0 && field.length < length)) {
          score = s;
          length = field.length;
        }
      }
      if (score > 0) scored.push({ item, score, length });
    }
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        a.length - b.length ||
        (a.item.key < b.item.key ? -1 : a.item.key > b.item.key ? 1 : 0),
    );
    result = scored.map((s) => s.item);
  }
  return options.limit === undefined ? result : result.slice(0, options.limit);
}
