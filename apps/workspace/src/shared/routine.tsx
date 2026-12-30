import { cn, Icon } from "@study/ui";
import type { RoutineItem } from "@study/workspace-module";
import { useCallback } from "react";
import { useI18n } from "../i18n";
import { todayLocal, weekdayShort } from "./format";

/** Назва пункту розпорядку: власна назва блоку чи задачі, інакше тип блоку. */
export function useRoutineTitle(): (x: RoutineItem) => string {
  const { t } = useI18n();
  return useCallback((x: RoutineItem) => x.title || t(`kind.${x.kind as "gym"}`), [t]);
}

/** Коли: «14:00», «зараз», «пт 08:00» (завтра) або «сьогодні» для задачі без часу. */
export function useRoutineWhen(): (x: RoutineItem, now: number) => string {
  const { t, locale } = useI18n();
  return useCallback(
    (x: RoutineItem, now: number) => {
      if (x.source === "block" && x.startMs <= now && now < x.endMs) return t("routine.now");
      const day = x.date === todayLocal() ? "" : `${weekdayShort(x.date, locale)} `;
      return `${day}${x.time ?? (day ? "" : t("routine.today"))}`.trim();
    },
    [t, locale],
  );
}

/** Компактний список наступних рутин (віджет «Сьогодні» й вікно на робочому столі). */
export function RoutineList({ items }: { items: RoutineItem[] }) {
  const title = useRoutineTitle();
  const when = useRoutineWhen();
  const now = Date.now();
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((x) => {
        const current = x.source === "block" && x.startMs <= now && now < x.endMs;
        return (
          <li key={x.id} className="t-body flex items-center gap-3">
            <span
              className={cn(
                "w-16 shrink-0 tabular-nums",
                current ? "text-(--c-accent-text)" : "text-on-surface-muted",
              )}
            >
              {when(x, now)}
            </span>
            <span className={cn("min-w-0 flex-1 truncate", current && "font-semibold")}>
              {title(x)}
            </span>
            {x.source === "task" && (
              <Icon name="repeat" size={16} className="shrink-0 text-on-surface-muted" />
            )}
          </li>
        );
      })}
    </ul>
  );
}
