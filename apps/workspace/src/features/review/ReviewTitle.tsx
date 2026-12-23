import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { TitlePair } from "../../shared/TitlePair";

/** «Огляд / Звіт дня» — перемикач у назві екрана. */
export function ReviewTitle({ value }: { value: "period" | "day" }) {
  const { t } = useI18n();
  return (
    <TitlePair
      label={t("review.switch")}
      items={[
        { title: t("review.title"), href: href({ tab: "review" }), current: value === "period" },
        {
          title: t("review.byDay"),
          href: href({ tab: "review", view: "day" }),
          current: value === "day",
        },
      ]}
    />
  );
}
