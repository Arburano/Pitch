import { ScreenShell } from "@study/ui";
import { useT } from "../../shared/i18n";
import { ActivityCharts } from "./ActivityCharts";

/** Прогрес: скільки часу, серія й динаміка вправ — лише те, що справді виміряно. */
export function ProgressScreen() {
  const t = useT();
  return (
    <ScreenShell
      header={{ title: t("progress.title"), large: true, plain: true }}
      primary={<ActivityCharts />}
    />
  );
}
