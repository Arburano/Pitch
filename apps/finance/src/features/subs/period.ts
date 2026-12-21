import type { SubPeriod } from "@study/finance-module";
import type { TFunction } from "../../i18n";

/** «щомісяця» / «кожні 2 міс.». */
export function periodLabel(t: TFunction, period: SubPeriod, every: number): string {
  return every === 1 ? t(`subs.period.${period}`) : t(`subs.every.${period}`, { n: every });
}
