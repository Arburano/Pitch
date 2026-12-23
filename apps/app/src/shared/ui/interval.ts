import { describeInterval } from "@study/core";
import type { TFunction } from "../i18n";

/** «10 хв», «3 дні», «1,5 року». */
export function formatInterval(t: TFunction, locale: string, ms: number): string {
  const { unit, value } = describeInterval(ms);
  return t(`interval.${unit}`, { count: value, value: value.toLocaleString(locale) });
}
