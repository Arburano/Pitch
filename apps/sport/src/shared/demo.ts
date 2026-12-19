// Демо-дані браузерного Sport: активний план «Верх/Низ» (4 дні, блок 6 тижнів із розвантаженням)
// і ~20 тижнів історії з подвійною прогресією, пропусками й рекордами. Генератор — чиста функція
// від сьогоднішньої дати (детермінований псевдовипадковий ряд), запис — у `data.tsx`.

import { addDays, isoWeekday, type PlanDraft, weekStartOf } from "@study/sport-module";

const K = {
  bench: "fedb:Barbell_Bench_Press_-_Medium_Grip",
  row: "fedb:Bent_Over_Barbell_Row",
  ohp: "fedb:Standing_Military_Press",
  pulldown: "fedb:Wide-Grip_Lat_Pulldown",
  raise: "fedb:Side_Lateral_Raise",
  curl: "fedb:Barbell_Curl",
  pushdown: "fedb:Triceps_Pushdown",
  squat: "fedb:Barbell_Squat",
  rdl: "fedb:Romanian_Deadlift",
  legPress: "fedb:Leg_Press",
  legCurl: "fedb:Lying_Leg_Curls",
  calf: "fedb:Standing_Calf_Raises",
  incline: "fedb:Incline_Dumbbell_Press",
  dbPress: "fedb:Dumbbell_Shoulder_Press",
  cableRow: "fedb:Seated_Cable_Rows",
  facePull: "fedb:Face_Pull",
  hammer: "fedb:Hammer_Curls",
  hipThrust: "fedb:Barbell_Hip_Thrust",
  legExt: "fedb:Leg_Extensions",
  seatedCalf: "fedb:Seated_Calf_Raise",
} as const;

export const DEMO_EXERCISES = K;

/** Блок плану: 6 тижнів, шостий — розвантаження. */
export const DEMO_LENGTH_WEEKS = 6;
/** Скільки тижнів історії до поточного. */
export const DEMO_HISTORY_WEEKS = 20;

interface DemoItem {
  key: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  rir: number;
  restS: number;
  warmupSets?: number;
  group?: string;
  technique?: "dropset";
  linear?: boolean;
  /** Вага 20 тижнів тому і крок, г. */
  startG: number;
  stepG: number;
}

interface DemoDay {
  key: string;
  name: string;
  nameUk: string;
  weekday: number;
  items: DemoItem[];
}

export const DEMO_DAYS: DemoDay[] = [
  {
    key: "upper-a",
    name: "Upper A",
    nameUk: "Верх A",
    weekday: 1,
    items: [
      {
        key: K.bench,
        sets: 4,
        repsMin: 6,
        repsMax: 8,
        rir: 2,
        restS: 150,
        warmupSets: 2,
        startG: 65_000,
        stepG: 2_500,
      },
      {
        key: K.row,
        sets: 4,
        repsMin: 8,
        repsMax: 10,
        rir: 2,
        restS: 120,
        startG: 55_000,
        stepG: 2_500,
      },
      {
        key: K.ohp,
        sets: 3,
        repsMin: 6,
        repsMax: 8,
        rir: 2,
        restS: 120,
        linear: true,
        startG: 37_500,
        stepG: 1_250,
      },
      {
        key: K.pulldown,
        sets: 3,
        repsMin: 10,
        repsMax: 12,
        rir: 2,
        restS: 90,
        startG: 47_500,
        stepG: 2_500,
      },
      {
        key: K.raise,
        sets: 3,
        repsMin: 12,
        repsMax: 15,
        rir: 1,
        restS: 0,
        group: "A",
        startG: 7_000,
        stepG: 1_000,
      },
      {
        key: K.curl,
        sets: 3,
        repsMin: 10,
        repsMax: 12,
        rir: 1,
        restS: 90,
        group: "A",
        startG: 22_500,
        stepG: 2_500,
      },
      {
        key: K.pushdown,
        sets: 3,
        repsMin: 10,
        repsMax: 12,
        rir: 1,
        restS: 90,
        technique: "dropset",
        startG: 22_500,
        stepG: 2_500,
      },
    ],
  },
  {
    key: "lower-a",
    name: "Lower A",
    nameUk: "Низ A",
    weekday: 3,
    items: [
      {
        key: K.squat,
        sets: 4,
        repsMin: 5,
        repsMax: 7,
        rir: 2,
        restS: 180,
        warmupSets: 3,
        startG: 80_000,
        stepG: 2_500,
      },
      {
        key: K.rdl,
        sets: 3,
        repsMin: 8,
        repsMax: 10,
        rir: 2,
        restS: 150,
        startG: 65_000,
        stepG: 2_500,
      },
      {
        key: K.legPress,
        sets: 3,
        repsMin: 10,
        repsMax: 12,
        rir: 2,
        restS: 120,
        startG: 120_000,
        stepG: 5_000,
      },
      {
        key: K.legCurl,
        sets: 3,
        repsMin: 10,
        repsMax: 12,
        rir: 1,
        restS: 90,
        startG: 30_000,
        stepG: 2_500,
      },
      {
        key: K.calf,
        sets: 4,
        repsMin: 10,
        repsMax: 15,
        rir: 1,
        restS: 60,
        startG: 60_000,
        stepG: 5_000,
      },
    ],
  },
  {
    key: "upper-b",
    name: "Upper B",
    nameUk: "Верх B",
    weekday: 5,
    items: [
      {
        key: K.incline,
        sets: 4,
        repsMin: 8,
        repsMax: 10,
        rir: 2,
        restS: 120,
        warmupSets: 1,
        startG: 22_000,
        stepG: 2_000,
      },
      {
        key: K.cableRow,
        sets: 4,
        repsMin: 8,
        repsMax: 10,
        rir: 2,
        restS: 120,
        startG: 50_000,
        stepG: 2_500,
      },
      {
        key: K.dbPress,
        sets: 3,
        repsMin: 8,
        repsMax: 10,
        rir: 2,
        restS: 120,
        startG: 16_000,
        stepG: 2_000,
      },
      {
        key: K.facePull,
        sets: 3,
        repsMin: 12,
        repsMax: 15,
        rir: 1,
        restS: 60,
        startG: 15_000,
        stepG: 2_500,
      },
      {
        key: K.hammer,
        sets: 3,
        repsMin: 10,
        repsMax: 12,
        rir: 1,
        restS: 60,
        startG: 12_000,
        stepG: 2_000,
      },
    ],
  },
  {
    key: "lower-b",
    name: "Lower B",
    nameUk: "Низ B",
    weekday: 6,
    items: [
      {
        key: K.squat,
        sets: 3,
        repsMin: 6,
        repsMax: 8,
        rir: 2,
        restS: 180,
        warmupSets: 2,
        startG: 75_000,
        stepG: 2_500,
      },
      {
        key: K.hipThrust,
        sets: 3,
        repsMin: 8,
        repsMax: 10,
        rir: 2,
        restS: 120,
        startG: 80_000,
        stepG: 5_000,
      },
      {
        key: K.legExt,
        sets: 3,
        repsMin: 12,
        repsMax: 15,
        rir: 1,
        restS: 90,
        startG: 40_000,
        stepG: 2_500,
      },
      {
        key: K.legCurl,
        sets: 3,
        repsMin: 10,
        repsMax: 12,
        rir: 1,
        restS: 90,
        startG: 30_000,
        stepG: 2_500,
      },
      {
        key: K.seatedCalf,
        sets: 4,
        repsMin: 12,
        repsMax: 15,
        rir: 1,
        restS: 60,
        startG: 40_000,
        stepG: 2_500,
      },
    ],
  },
];

/** Чернетка плану для `createPlan` (модуль Sport). */
export function demoPlanDraft(): PlanDraft {
  return {
    name: "Upper/Lower · hypertrophy",
    nameUk: "Верх/Низ · гіпертрофія",
    goal: "hypertrophy",
    source: "llm",
    units: "kg",
    lengthWeeks: DEMO_LENGTH_WEEKS,
    daysPerWeek: DEMO_DAYS.length,
    weeks: [
      { week: 1 },
      { week: 2 },
      { week: 3 },
      { week: 4 },
      { week: 5 },
      { week: 6, label: "Deload", deload: true, setsFactor: 0.5, loadFactor: 0.9 },
    ],
    progression: { type: "double", incrementG: 2_500 },
    days: DEMO_DAYS.map((d) => ({
      key: d.key,
      name: d.name,
      nameUk: d.nameUk,
      weekday: d.weekday,
      items: d.items.map((i) => ({
        exerciseKey: i.key,
        groupLabel: i.group ?? null,
        sets: i.sets,
        repsMin: i.repsMin,
        repsMax: i.repsMax,
        rirMin: i.rir,
        rirMax: i.rir,
        restS: i.restS,
        warmupSets: i.warmupSets ?? 0,
        technique: i.technique ?? null,
        load: { kind: "weight", loadG: i.startG },
        progression: i.linear
          ? { type: "linear", incrementG: i.stepG, every: "week" }
          : { type: "double", incrementG: i.stepG },
      })),
    })),
  };
}

export interface DemoSet {
  /** Індекс пункту в дні (для `planItemId`). */
  item: number;
  exerciseKey: string;
  kind: "warmup" | "work" | "drop";
  groupLabel: string | null;
  loadG: number;
  reps: number;
  rir: number | null;
  /** Хвилин від початку тренування. */
  atMin: number;
}

export interface DemoWorkout {
  dayKey: string;
  date: string;
  /** Тиждень блоку 1…6. */
  week: number;
  status: "done" | "skipped";
  /** Початок, хвилин від півночі (локальний час). */
  startMin: number;
  durationMin: number;
  rpe: number | null;
  note: string | null;
  sets: DemoSet[];
}

/** Детермінований ряд [0, 1) (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const roundTo = (g: number, step: number) => Math.max(step, Math.round(g / step) * step);

/** Початок блоку: понеділок за `DEMO_HISTORY_WEEKS` тижнів до поточного. */
export function demoStartDate(today: string): string {
  return addDays(weekStartOf(today, 1), -7 * DEMO_HISTORY_WEEKS);
}

const NOTES = [
  "Коліно ок. Наступного разу — ширша постановка.",
  "Погано спав, вага йшла важко.",
  "Відчуття чудові, техніка стабільна.",
  "Лікоть трохи нив на розгинаннях.",
];

/**
 * Історія з `demoStartDate(today)` до вчора: 4 дні на тиждень, подвійна прогресія (лінійна для
 * жиму стоячи), шостий тиждень блоку — розвантаження, ~6 % пропусків і два явно пропущені дні.
 */
export function demoHistory(today: string): DemoWorkout[] {
  const rand = rng(20_261_215);
  const start = demoStartDate(today);
  // Стан пункту: вага й «рівень» повторів (між repsMin і repsMax).
  const state = new Map<string, { loadG: number; level: number }>();
  const keyOf = (day: string, i: number) => `${day}:${i}`;
  const out: DemoWorkout[] = [];
  let skippedMarked = 0;
  for (let w = 0; w < DEMO_HISTORY_WEEKS + 1; w++) {
    const week = (w % DEMO_LENGTH_WEEKS) + 1;
    const deload = week === DEMO_LENGTH_WEEKS;
    for (const day of DEMO_DAYS) {
      const date = addDays(start, w * 7 + day.weekday - 1);
      if (date >= today) continue;
      const roll = rand();
      if (!deload && roll < 0.06) {
        // Пропуск: двічі — явно «пропущено», решта — просто без запису.
        if (skippedMarked < 2 && w > 4) {
          skippedMarked++;
          out.push({
            dayKey: day.key,
            date,
            week,
            status: "skipped",
            startMin: 0,
            durationMin: 0,
            rpe: null,
            note: null,
            sets: [],
          });
        }
        continue;
      }
      const startMin = 17 * 60 + 30 + Math.floor(rand() * 90);
      const sets: DemoSet[] = [];
      let t = 4;
      const off = rand() < 0.08; // поганий день: на повтор менше
      day.items.forEach((it, idx) => {
        const k = keyOf(day.key, idx);
        const s = state.get(k) ?? { loadG: it.startG, level: it.repsMin };
        state.set(k, s);
        const group = it.group ?? null;
        if (!deload && it.warmupSets) {
          const pcts =
            it.warmupSets === 1 ? [0.6] : it.warmupSets === 2 ? [0.5, 0.75] : [0.4, 0.6, 0.8];
          const reps = it.warmupSets === 1 ? [6] : it.warmupSets === 2 ? [10, 5] : [10, 5, 3];
          pcts.forEach((p, i) => {
            sets.push({
              item: idx,
              exerciseKey: it.key,
              kind: "warmup",
              groupLabel: group,
              loadG: roundTo(s.loadG * p, 2_500),
              reps: reps[i] ?? 5,
              rir: null,
              atMin: t,
            });
            t += 2;
          });
        }
        if (deload) {
          const n = Math.ceil(it.sets * 0.5);
          for (let i = 0; i < n; i++) {
            sets.push({
              item: idx,
              exerciseKey: it.key,
              kind: "work",
              groupLabel: group,
              loadG: roundTo(s.loadG * 0.9, it.stepG),
              reps: it.repsMin,
              rir: 4,
              atMin: t,
            });
            t += 3;
          }
          return;
        }
        const level = Math.round(s.level) - (off ? 1 : 0);
        const done: number[] = [];
        for (let i = 0; i < it.sets; i++) {
          const fatigue = i >= 2 ? (rand() < 0.6 ? 1 : 0) : 0;
          const reps = Math.max(it.repsMin - 1, Math.min(it.repsMax, level - fatigue));
          done.push(reps);
          sets.push({
            item: idx,
            exerciseKey: it.key,
            kind: "work",
            groupLabel: group,
            loadG: s.loadG,
            reps,
            rir: i === it.sets - 1 ? Math.max(0, it.rir - 1) : it.rir,
            atMin: t,
          });
          t += group ? 2 : 3;
        }
        if (it.technique === "dropset") {
          for (const [p, reps] of [
            [0.7, 8],
            [0.45, 6],
          ] as const) {
            sets.push({
              item: idx,
              exerciseKey: it.key,
              kind: "drop",
              groupLabel: group,
              loadG: roundTo(s.loadG * p, 2_500),
              reps,
              rir: 0,
              atMin: t,
            });
            t += 1;
          }
        }
        // Прогресія: усі підходи на верхній межі → крок ваги; інакше рівень росте.
        if (it.linear) {
          if (done.every((r) => r >= it.repsMin) && rand() < 0.55) s.loadG += it.stepG;
        } else if (done.every((r) => r >= it.repsMax)) {
          s.loadG += it.stepG;
          s.level = it.repsMin;
        } else {
          s.level = Math.min(it.repsMax, s.level + 0.4 + rand() * 0.5);
        }
      });
      out.push({
        dayKey: day.key,
        date,
        week,
        status: "done",
        startMin,
        durationMin: t + 6 + Math.floor(rand() * 8),
        rpe: deload ? 6 : 7 + Math.floor(rand() * 3),
        note: rand() < 0.1 ? (NOTES[Math.floor(rand() * NOTES.length)] ?? null) : null,
        sets,
      });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Чи день плану припадає на дату (для перевірок). */
export const isTrainingWeekday = (date: string) =>
  DEMO_DAYS.some((d) => d.weekday === isoWeekday(date));
