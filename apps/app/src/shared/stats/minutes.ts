import { minutesByDay, streakDays } from "@study/core";
import { createRepository, schema } from "@study/db";
import { create } from "zustand";
import { getLocalStore } from "../data/localStore";

interface MinutesState {
  /** Хвилини навчання сьогодні (журнал `activity_log`). */
  today: number;
  /** Днів поспіль із навчанням. */
  streak: number;
  loaded: boolean;
  refresh: () => Promise<void>;
}

/** Сьогоднішні хвилини й серія — спільні для сайдбару й «Сьогодні». */
export const useMinutes = create<MinutesState>()((set) => ({
  today: 0,
  streak: 0,
  loaded: false,
  refresh: async () => {
    try {
      const rows = await createRepository(await getLocalStore(), schema.activityLog).list();
      const now = Date.now();
      set({
        today: minutesByDay(rows, now, 1)[0]?.minutes ?? 0,
        streak: streakDays(rows, now),
        loaded: true,
      });
    } catch {
      set({ loaded: true }); // БД недоступна — лишаємо попередні числа
    }
  },
}));
