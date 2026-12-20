import { SegmentedControl } from "@study/ui";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";

/** Перемикач «Список / План дня» у шапці «Сьогодні» (SCREENS §21). */
export function ViewSwitch({ value, block }: { value: "list" | "plan"; block?: boolean }) {
  const { t } = useI18n();
  return (
    <SegmentedControl
      label={t("plan.switch")}
      block={block}
      value={value}
      options={[
        { value: "list", label: t("plan.list"), icon: "list" },
        { value: "plan", label: t("plan.title"), icon: "view_timeline" },
      ]}
      onChange={(v) => go(v === "plan" ? { tab: "today", view: "plan" } : { tab: "today" })}
    />
  );
}
