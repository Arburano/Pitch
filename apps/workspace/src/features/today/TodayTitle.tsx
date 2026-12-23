import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { TitlePair } from "../../shared/TitlePair";

/** «Сьогодні / План дня» — перемикач у назві екрана (SCREENS §21). */
export function TodayTitle({ value }: { value: "list" | "plan" }) {
  const { t } = useI18n();
  return (
    <TitlePair
      label={t("plan.switch")}
      items={[
        { title: t("today.title"), href: href({ tab: "today" }), current: value === "list" },
        {
          title: t("plan.title"),
          href: href({ tab: "today", view: "plan" }),
          current: value === "plan",
        },
      ]}
    />
  );
}
