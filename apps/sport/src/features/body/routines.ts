// Комплекси «Тіла»: вправи, дозування й підписи. Дозування загальне, не лікувальне призначення.

export interface RoutineItem {
  key: string;
  sets: number;
  /** Повтори, що пишемо в підхід (для утримання — по одному на кожен бік). */
  reps: number;
  /** Утримання, секунди: показуємо замість повторів. */
  holdS?: number;
  /** Ключ підпису `body.tip.*`. */
  tip: string;
}

export const ROUTINES: Record<"posture" | "feet", { minutes: number; items: RoutineItem[] }> = {
  posture: {
    minutes: 12,
    items: [
      { key: "own:chin_tuck", sets: 2, reps: 10, tip: "chin" },
      { key: "own:wall_angel", sets: 2, reps: 10, tip: "wall" },
      { key: "own:cat_cow", sets: 2, reps: 8, tip: "cat" },
      { key: "own:bird_dog", sets: 3, reps: 6, tip: "dog" },
      { key: "fedb:Side_Bridge", sets: 3, reps: 1, holdS: 20, tip: "side" },
    ],
  },
  feet: {
    minutes: 9,
    items: [
      { key: "own:foot_eversion", sets: 3, reps: 12, tip: "evert" },
      { key: "own:short_foot", sets: 3, reps: 10, tip: "short" },
      { key: "own:single_leg_balance", sets: 3, reps: 2, holdS: 30, tip: "balance" },
      { key: "fedb:Standing_Calf_Raises", sets: 3, reps: 12, tip: "calf" },
    ],
  },
};
