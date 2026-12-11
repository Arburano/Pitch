import { Newspaper } from "@phosphor-icons/react";
import { useI18n } from "../../i18n";
import { Empty, ScreenTitle } from "../../shared/ui";

/** Новини ще не перенесено (MAP: feeds/news) — порожній стан, як у Flutter без джерел. */
export function NewsScreen() {
  const { t } = useI18n();
  return (
    <>
      <ScreenTitle title={t("news.title")} />
      <Empty
        icon={Newspaper}
        title={t("news.empty.title")}
        description={t("news.empty.description")}
      />
    </>
  );
}
