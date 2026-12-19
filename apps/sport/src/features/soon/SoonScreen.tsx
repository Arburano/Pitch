import { EmptyState, ScreenShell } from "@study/ui";
import type { ReactNode } from "react";
import { type MessageKey, useI18n } from "../../i18n";

/** Заглушка розділів, що зʼявляться в наступних етапах (Аналітика, Вправи — S7; Налаштування). */
export function SoonScreen({
  title,
  icon,
  text,
  actions,
}: {
  title: MessageKey;
  icon: string;
  text: MessageKey;
  actions?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <ScreenShell
      header={{ title: t(title), large: true, actions }}
      primary={
        <EmptyState
          icon={icon}
          title={t("soon.title")}
          description={t(text)}
          className="mx-auto max-w-lg"
        />
      }
    />
  );
}
