import { IconButton, Skeleton } from "@study/ui";
import type { RoutineItem } from "@study/workspace-module";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { useCommand, useWorkspace } from "../../shared/data";
import { useMinute } from "../../shared/minute";
import { RoutineList } from "../../shared/routine";

/** Компактний віджет «Далі»: кілька наступних рутин; на ПК — кнопка вікна на робочому столі. */
export function RoutineCard() {
  const { t } = useI18n();
  const { desktopWidget, notify } = useWorkspace();
  const agent = useAgentUi();
  const phone = notify && !notify.fake ? notify : null;
  const pin = () =>
    phone?.widgetPin().then(
      (ok) => ok || agent.notice(t("routine.pinFailed")),
      () => agent.notice(t("routine.pinFailed")),
    );
  // Щохвилини перечитуємо: пункт, що скінчився, зникає сам.
  const minute = useMinute();
  const q = useCommand<RoutineItem[]>(
    "ws.routine.next",
    { limit: 4, minute },
    { keepPrevious: true },
  );
  if (q.status === "loading") return <Skeleton className="mt-3 h-28 rounded-2xl" />;
  if (q.status !== "ready") return null;
  return (
    <section aria-label={t("routine.title")} className="mt-3 rounded-2xl bg-surface p-4">
      <div className="flex items-center justify-between gap-3 pb-2">
        <h2 className="t-label text-on-surface-muted">{t("routine.title")}</h2>
        {(desktopWidget || phone) && (
          <IconButton
            icon="widgets"
            label={desktopWidget ? t("routine.desktop") : t("routine.phone")}
            onClick={() => void (desktopWidget ? desktopWidget.open() : pin())}
            className="-my-2 rounded-full"
          />
        )}
      </div>
      {q.data.length === 0 ? (
        <p className="t-body text-on-surface-muted">{t("routine.empty")}</p>
      ) : (
        <RoutineList items={q.data} />
      )}
    </section>
  );
}
