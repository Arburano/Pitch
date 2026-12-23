import { formatTimecode, watchedFraction } from "@study/core";
import { Icon, MetaLabel, ProgressBar } from "@study/ui";
import { useEffect, useState } from "react";
import { useT } from "../../shared/i18n";
import { type RecentItem, recentMedia } from "../../shared/media/history";
import { openRecent } from "../../shared/media/openRecent";

const ICONS: Record<RecentItem["kind"], string> = {
  youtube: "smart_display",
  url: "link",
  local: "video_file",
};

/**
 * «Продовжити перегляд»: YouTube і посилання відкриваються одразу з того ж місця. Локальний
 * файл браузер / WebView не дає відкрити за шляхом — його треба вибрати знову, і він впізнається
 * за ім'ям і розміром.
 */
export function RecentList({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  const [items, setItems] = useState<RecentItem[]>([]);

  useEffect(() => {
    void recentMedia()
      .then(setItems)
      .catch(() => setItems([]));
  }, []);

  if (items.length === 0) return null;

  function open(item: RecentItem) {
    if (openRecent(item)) onOpen();
  }

  return (
    <section className="flex flex-col gap-3">
      <MetaLabel>{t("player.recent")}</MetaLabel>
      <ul className="flex flex-col gap-1">
        {items.map((item) => {
          const at = formatTimecode(item.positionMs);
          const status = item.finished
            ? t("player.recentWatched")
            : item.durationMs
              ? `${at} / ${formatTimecode(item.durationMs)}`
              : at;
          const body = (
            <>
              <Icon name={ICONS[item.kind]} className="text-on-surface-variant" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate t-title-md">{item.title}</span>
                {item.kind === "local" && !item.finished ? (
                  <span className="t-body-md text-on-surface-variant">
                    {t("player.recentLocal", { time: at })}
                  </span>
                ) : (
                  <MetaLabel>{status}</MetaLabel>
                )}
                <ProgressBar
                  value={watchedFraction(item.positionMs, item.durationMs, item.finished)}
                  label={status}
                />
              </span>
            </>
          );
          const row = "flex w-full items-start gap-3 rounded-md px-2 py-2 text-left";
          return (
            <li key={item.episodeId}>
              {item.kind === "local" ? (
                <div className={row}>{body}</div>
              ) : (
                <button
                  type="button"
                  className={`${row} touch:min-h-11 transition-state hover:bg-surface-high`}
                  onClick={() => open(item)}
                >
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
