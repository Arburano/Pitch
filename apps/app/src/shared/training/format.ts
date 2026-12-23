import type { ExerciseInfo } from "@study/core";
import type { TFunction } from "../i18n";

/** Результат у одиницях вправи: «23,4 с», «Обсяг 6», «12 правильних». */
export function formatScore(
  t: TFunction,
  locale: string,
  info: ExerciseInfo,
  score: number,
): string {
  switch (info.unit) {
    case "seconds":
      return t("training.score.seconds", {
        value: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(score),
      });
    case "span":
      return t("training.score.span", { value: score });
    case "correct":
      return t("training.score.correct", { count: score });
    case "percent":
      return t("training.score.percent", { value: Math.round(score) });
  }
}

export const SKILL_ICONS = {
  attention: "center_focus_strong",
  memory: "grid_view",
  logic: "extension",
  speed: "bolt",
  flexibility: "alt_route",
} as const;

/** Підпис рівня для вправи: «N = 2», «Старт: 5 клітинок», «Рівень 2». */
export function formatLevel(t: TFunction, info: ExerciseInfo, level: number): string {
  switch (info.id) {
    case "lastn":
      return t("training.level.lastn", { value: level });
    case "backward":
      return t("training.level.backward", { count: level });
    case "corsi":
      return t("training.level.corsi", { value: level });
    default:
      return t("training.level.generic", { value: level });
  }
}
