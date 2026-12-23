import type { ExerciseView, WorkoutDetail } from "@study/sport-module";
import { useEffect, useState } from "react";
import { type Locale, useI18n } from "../i18n";
import { errorMessage, useSport } from "./data";

/**
 * Пакет читань однієї команди для списку id (вправи дня, деталі тренувань історії).
 * Повертає мапу id → результат; помилка одного — у консоль, решта показується.
 */
function useMany<T>(id: string, keys: readonly string[], inputOf: (k: string) => unknown) {
  const { invoke, version } = useSport();
  const sig = keys.join("|");
  const [map, setMap] = useState<Map<string, T>>(new Map());
  const [error, setError] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `sig` — серіалізований список ключів; version — тригер перечитування
  useEffect(() => {
    let alive = true;
    const list = sig ? sig.split("|") : [];
    Promise.allSettled(list.map((k) => invoke<T>(id, inputOf(k)))).then((rs) => {
      if (!alive) return;
      const out = new Map<string, T>();
      rs.forEach((r, i) => {
        const k = list[i] as string;
        if (r.status === "fulfilled") out.set(k, r.value);
        else {
          console.error(`sport: ${id} ${k} failed`, r.reason);
          setError(errorMessage(r.reason));
        }
      });
      setMap(out);
    });
    return () => {
      alive = false;
    };
  }, [id, sig, version, invoke]);
  return { map, error };
}

/** Вправи за ключами (назви, мʼязи, обладнання, нотатка). */
export function useExercises(keys: readonly string[]) {
  return useMany<ExerciseView>("sport.exercise.get", [...new Set(keys)].sort(), (key) => ({ key }))
    .map;
}

/** Деталі тренувань (рекорди, обсяг) за id. */
export function useWorkoutDetails(ids: readonly string[]) {
  return useMany<WorkoutDetail>("sport.workout.get", ids, (id) => ({ id })).map;
}

/** Назва вправи мовою інтерфейсу (українська — якщо є). */
export function exerciseName(
  e:
    | {
        name?: string | null;
        nameUk?: string | null;
        exerciseName?: string | null;
        exerciseNameUk?: string | null;
      }
    | undefined,
  locale: Locale,
  fallback = "",
): string {
  if (!e) return fallback;
  const uk = e.nameUk ?? e.exerciseNameUk ?? null;
  const en = e.name ?? e.exerciseName ?? null;
  return (locale === "uk" ? (uk ?? en) : (en ?? uk)) ?? fallback;
}

/** Назва дня/плану мовою інтерфейсу. */
export function localName(x: { name: string; nameUk: string | null }, locale: Locale): string {
  return locale === "uk" ? (x.nameUk ?? x.name) : x.name;
}

export function useNames() {
  const { locale } = useI18n();
  return {
    ex: (e: Parameters<typeof exerciseName>[0], fallback?: string) =>
      exerciseName(e, locale, fallback),
    name: (x: { name: string; nameUk: string | null }) => localName(x, locale),
  };
}

/** Тікер раз на `ms` (для тривалості сесії й таймера). */
export function useNow(ms = 1000, enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms, enabled]);
  return now;
}
