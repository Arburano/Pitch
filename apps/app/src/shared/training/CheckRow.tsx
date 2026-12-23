import { useI18n } from "../i18n";
import { RowLink } from "../ui/Big";
import type { CheckData } from "./data";

/** Вхід до перевірки здібностей. `onlyDue` — показувати, лише коли прийшов час. */
export function CheckRow({ check, onlyDue }: { check: CheckData | null; onlyDue?: boolean }) {
  const { t, locale } = useI18n();
  if (!check) return null;
  const { state } = check;
  if (onlyDue && state.kind !== "due") return null;
  const aside =
    state.kind === "first"
      ? t("check.minutes")
      : state.kind === "due"
        ? t("check.due")
        : state.kind === "wait"
          ? new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(state.at)
          : undefined;
  return <RowLink to="/brain/check" icon="monitoring" title={t("check.title")} aside={aside} />;
}
