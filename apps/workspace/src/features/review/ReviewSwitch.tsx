import { SegmentedControl } from "@study/ui";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";

/** Перемикач вкладки «Огляд»: «За період» / «Звіт дня» (SCREENS §17). */
export function ReviewSwitch({ value, block }: { value: "period" | "day"; block?: boolean }) {
  const { t } = useI18n();
  return (
    <SegmentedControl
      label={t("review.switch")}
      block={block ?? false}
      value={value}
      options={[
        { value: "period", label: t("review.byPeriod"), icon: "bar_chart" },
        { value: "day", label: t("review.byDay"), icon: "view_timeline" },
      ]}
      onChange={(v) => go(v === "day" ? { tab: "review", view: "day" } : { tab: "review" })}
    />
  );
}
