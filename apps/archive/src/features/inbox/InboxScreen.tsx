import { CalendarBlank, FolderSimpleDashed, GearSix, Tray, X } from "@phosphor-icons/react";
import { Skeleton } from "@study/ui";
import { useMemo, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { countsByDay, localDay } from "../../shared/calendar";
import { useArchive } from "../../shared/data";
import { Feed } from "../../shared/FeedView";
import { Empty, IconAction, ScreenTitle } from "../../shared/ui";
import { ItemCalendar } from "./ItemCalendar";

export function InboxScreen() {
  const { t } = useI18n();
  const { state } = useArchive();
  const [calendar, setCalendar] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const entries = state.status === "ready" ? state.entries : [];
  const counts = useMemo(() => countsByDay(entries.map((e) => e.item.createdAt)), [entries]);
  const shown = useMemo(
    () => (day ? entries.filter((e) => localDay(e.item.createdAt) === day) : entries),
    [entries, day],
  );
  const title = (
    <ScreenTitle
      title={t("inbox.title")}
      size="small"
      actions={
        <>
          <IconAction
            icon={CalendarBlank}
            label={t("inbox.calendar")}
            disabled={entries.length === 0}
            onClick={() => setCalendar(true)}
          />
          <IconAction
            icon={GearSix}
            label={t("settings.title")}
            onClick={() => go({ tab: "settings" })}
          />
        </>
      }
    />
  );

  if (state.status === "loading") {
    return (
      <>
        {title}
        <div className="flex flex-col gap-4 px-page pt-8">
          <Skeleton className="h-10 w-48" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      </>
    );
  }
  if (state.status === "error") {
    return (
      <>
        {title}
        <Empty icon={FolderSimpleDashed} title={t("inbox.error", { message: state.message })} />
      </>
    );
  }
  return (
    <>
      {title}
      {state.mock && <p className="t-meta px-page text-on-surface-muted">{t("mock.banner")}</p>}
      {state.entries.length === 0 ? (
        <Empty
          icon={Tray}
          title={t("inbox.empty.title")}
          description={t("inbox.empty.description")}
        />
      ) : (
        <>
          {day && (
            <button
              type="button"
              onClick={() => setDay(null)}
              className="t-label mx-page mb-2 flex min-h-11 w-fit items-center gap-2 rounded-full border border-outline-variant px-4 text-on-surface transition-state hover:bg-surface-high"
            >
              <X size={16} aria-hidden />
              {t("inbox.day.shown", { day })} · {t("inbox.day.clear")}
            </button>
          )}
          <Feed entries={shown} />
        </>
      )}
      <ItemCalendar
        open={calendar}
        onOpenChange={setCalendar}
        counts={counts}
        today={localDay(new Date())}
        selected={day}
        onPick={(d) => {
          setDay(d);
          setCalendar(false);
        }}
      />
    </>
  );
}
