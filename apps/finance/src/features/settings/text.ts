import type { TFunction } from "../../i18n";
import type { UiLocale } from "../../shared/format";
import { stampWhen } from "../../shared/savingsForm";

/** «За 1 дн.» / «У день списання» / «Без нагадування». */
export function remindLabel(t: TFunction, days: number): string {
  if (days < 0) return t("sub.remind.none");
  if (days === 0) return t("sub.remind.same");
  return t("sub.remind.days", { n: days });
}

/** «щойно» (до хвилини), «о 14:05» (сьогодні), «12 груд, 14:05»; null — «ще не було». */
export function syncWhen(t: TFunction, locale: UiLocale, at: number | null, now = Date.now()) {
  if (at === null) return t("sync.never");
  if (now - at < 60_000) return t("sync.justNow");
  const loc = locale === "en" ? "en-GB" : "uk-UA";
  const day = (ms: number) => new Date(ms).toDateString();
  if (day(at) === day(now)) {
    const time = new Intl.DateTimeFormat(loc, { hour: "2-digit", minute: "2-digit" }).format(at);
    return t("sync.today", { time });
  }
  return stampWhen(at, locale);
}
