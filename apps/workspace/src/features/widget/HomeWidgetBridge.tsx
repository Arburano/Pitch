import type { RoutineItem } from "@study/workspace-module";
import { useEffect } from "react";
import { useI18n } from "../../i18n";
import { useCommand, useWorkspace } from "../../shared/data";
import { useMinute } from "../../shared/minute";
import { useRoutineTitle, useRoutineWhen } from "../../shared/routine";

/** Android: віддає віджету головного екрана найближчі рутини (на два дні наперед). */
export function HomeWidgetBridge() {
  const { notify } = useWorkspace();
  const { t } = useI18n();
  const title = useRoutineTitle();
  const when = useRoutineWhen();
  const minute = useMinute();
  const q = useCommand<RoutineItem[]>(
    "ws.routine.next",
    { limit: 20, tick: Math.floor(minute / 10) },
    { keepPrevious: true, skip: !notify },
  );
  const items = q.data;
  useEffect(() => {
    if (!notify || !items) return;
    notify
      .widget({
        title: t("routine.title"),
        now: t("routine.now"),
        empty: t("routine.empty"),
        items: items.map((x) => ({
          startMs: x.startMs,
          endMs: x.endMs,
          block: x.source === "block",
          // Без «зараз»: це віджет рахує сам у момент показу.
          when: when(x, 0),
          title: title(x),
        })),
      })
      .catch((e: unknown) => console.warn("workspace: could not update the home widget", e));
  }, [notify, items, t, title, when]);
  return null;
}
