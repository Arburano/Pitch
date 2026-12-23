import { cn, Icon, Sheet } from "@study/ui";
import {
  APP_CATEGORIES,
  type AppCategory,
  type DayReport,
  type TimelineItem,
  wallOf,
} from "@study/workspace-module";
import { useEffect, useRef, useState } from "react";
import { type TFunction, useI18n } from "../../i18n";
import { errorMessage, ReadOnlyError, useWorkspace } from "../../shared/data";
import { appSessions, type Span, sessionsIn } from "../../shared/dayReportView";
import { formatDuration, formatMinutes } from "../../shared/timer";
import { Segmented } from "../../shared/ui";
import { CategoryMark } from "../../shared/usageUi";

export type DetailTarget = ({ kind: "hour" } & Span) | { kind: "app"; pkg: string };

/** Точна тривалість: менше хвилини — у секундах. */
const exact = (ms: number, t: TFunction) =>
  ms < 60_000 ? t("dayrep.seconds", { n: Math.round(ms / 1000) }) : formatDuration(ms, t);

/** Точні сеанси години або застосунку; для застосунку — ще й вибір категорії. */
export function DayReportSheet({
  report,
  target,
  onClose,
}: {
  report: DayReport | null;
  target: DetailTarget | null;
  onClose(): void;
}) {
  const { t } = useI18n();
  // Поки шторка закривається з анімацією, вміст лишається.
  const last = useRef<DetailTarget | null>(null);
  if (target) last.current = target;
  const shown = target ?? last.current;
  const clock = (ms: number) => (report ? wallOf(ms, report.timeZone).time : "");
  let title = "";
  let description = "";
  let items: TimelineItem[] = [];
  let category: AppCategory | null = null;
  if (report && shown?.kind === "hour") {
    title = t("dayrep.hourTitle", { from: clock(shown.startMs), to: clock(shown.endMs) });
    items = sessionsIn(report, shown);
    description = t("dayrep.sessions");
  } else if (report && shown?.kind === "app") {
    const sessions = appSessions(report, shown.pkg);
    items = sessions;
    title = sessions[0]?.label ?? shown.pkg;
    category = sessions[0]?.category ?? null;
    const ms = sessions.reduce((n, s) => n + Date.parse(s.endAt) - Date.parse(s.startAt), 0);
    description = t("dayrep.appDay", { time: formatDuration(ms, t), n: sessions.length });
  }
  return (
    <Sheet
      open={target !== null}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={<span className="tracking-normal normal-case">{description}</span>}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-4 pb-4">
        {shown?.kind === "app" && category && (
          <CategoryPicker pkg={shown.pkg} app={title} value={category} />
        )}
        <ol className="flex flex-col">
          {items.map((x) => (
            <li
              key={`${x.kind}:${x.startAt}:${itemTitle(x, t)}`}
              className="flex gap-3 border-b border-outline-variant py-2.5 last:border-b-0"
            >
              <span className="t-meta w-24 shrink-0 pt-0.5 text-on-surface-variant tabular-nums">
                {clock(Date.parse(x.startAt))}
                {x.kind !== "done" && `–${clock(Date.parse(x.endAt))}`}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                {shown?.kind === "hour" && <span className="t-label">{itemTitle(x, t)}</span>}
                <ItemMeta item={x} inApp={shown?.kind === "app"} />
              </span>
            </li>
          ))}
        </ol>
      </div>
    </Sheet>
  );
}

const itemTitle = (x: TimelineItem, t: TFunction): string =>
  x.kind === "app" ? x.label : (x.title ?? t("dayrep.noTask"));

function ItemMeta({ item: x, inApp }: { item: TimelineItem; inApp: boolean }) {
  const { t } = useI18n();
  const cls = "t-meta flex flex-wrap items-center gap-x-3 text-on-surface-variant";
  switch (x.kind) {
    case "app":
      return (
        <span className={cls}>
          {exact(Date.parse(x.endAt) - Date.parse(x.startAt), t)}
          {!inApp && <CategoryMark category={x.category} />}
        </span>
      );
    case "timer":
      return (
        <span className={cls}>
          <span className="inline-flex items-center gap-1 text-accent">
            <Icon name="timer" size={16} />
            {formatMinutes(x.minutes, t)}
          </span>
          {x.projectName}
          {x.running && <span>{t("dayrep.running")}</span>}
        </span>
      );
    case "done":
      return (
        <span className={cn(cls, "text-accent")}>
          <span className="inline-flex items-center gap-1">
            <Icon name="check_circle" size={16} filled />
            {t("dayrep.done")}
          </span>
        </span>
      );
    case "plan":
      return (
        <span className={cls}>
          {t(
            x.status === "done"
              ? "dayrep.done"
              : x.status === "missed"
                ? "dayrep.missed"
                : "dayrep.upcoming",
          )}
        </span>
      );
  }
}

function CategoryPicker({ pkg, app, value }: { pkg: string; app: string; value: AppCategory }) {
  const { t } = useI18n();
  const { mutate } = useWorkspace();
  const [error, setError] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: інший застосунок — без старої помилки
  useEffect(() => setError(null), [pkg]);
  const change = async (category: AppCategory) => {
    setError(null);
    try {
      await mutate("ws.usage.category.set", { pkg, category });
    } catch (e) {
      console.error("workspace: saving the app category failed", e);
      setError(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : t("usage.categoryFailed", { message: errorMessage(e) }),
      );
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <Segmented
        block
        label={t("usage.category", { app })}
        value={value}
        options={APP_CATEGORIES.map((c) => ({ value: c, label: t(`usage.cat.${c}`) }))}
        onChange={(c) => void change(c)}
      />
      {error && (
        <p role="alert" className="t-meta text-on-surface">
          {error}
        </p>
      )}
    </div>
  );
}
