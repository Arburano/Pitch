import { cn, Icon } from "@study/ui";
import type { AppCategory } from "@study/workspace-module";
import { useState, useSyncExternalStore } from "react";
import { useI18n } from "../i18n";
import { errorMessage, useWorkspace } from "./data";
import { ActionButton } from "./ui";
import type { UsageSyncState } from "./usageSync";

/** Стан імпорту використання застосунків (дозвіл, помилка, лічильник імпортів). */
export function useUsageState(): UsageSyncState {
  const { usage } = useWorkspace();
  return useSyncExternalStore(usage.subscribe, usage.get);
}

export const CATEGORY_ICON: Record<AppCategory, string> = {
  work: "work",
  neutral: "remove",
  distracting: "notification_important",
};

/** Категорія застосунку: іконка й слово; колір — лише додатковий сигнал для «відволікає». */
export function CategoryMark({ category }: { category: AppCategory }) {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        "t-caption inline-flex items-center gap-1 whitespace-nowrap",
        category === "distracting" ? "text-danger" : "text-on-surface-variant",
      )}
    >
      <Icon name={CATEGORY_ICON[category]} size={16} />
      {t(`usage.cat.${category}`)}
    </span>
  );
}

/** Немає дозволу: що збирається, де лишається, і кнопка системного екрана. */
export function UsageAccess() {
  const { t } = useI18n();
  const { usage } = useWorkspace();
  const [message, setMessage] = useState<string | null>(null);
  const open = async () => {
    setMessage(null);
    try {
      if (!(await usage.openSettings())) setMessage(t("usage.openManually"));
    } catch (e) {
      setMessage(`${errorMessage(e)}. ${t("usage.openManually")}`);
    }
    // Після повернення з налаштувань ще раз перевірить `UsageBridge`.
    await usage.sync();
  };
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="t-body text-on-surface-variant">{t("usage.what")}</p>
      <p className="t-body flex items-start gap-2 text-on-surface-variant">
        <Icon name="lock" size={18} className="mt-0.5 shrink-0 text-on-surface-muted" />
        {t("usage.stays")}
      </p>
      <ActionButton tone="accent" icon="open_in_new" onClick={() => void open()}>
        {t("usage.allow")}
      </ActionButton>
      <p className="t-meta text-on-surface-muted">{t("usage.allowHint")}</p>
      {message && (
        <p role="alert" className="t-meta text-on-surface">
          {message}
        </p>
      )}
    </div>
  );
}
