import { formatTimecode } from "@study/core";
import { Skeleton } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ReviewRow, useDueCards } from "../../shared/cards/ReviewRow";
import { useT } from "../../shared/i18n";
import { type RecentItem, recentMedia } from "../../shared/media/history";
import { openRecent } from "../../shared/media/openRecent";
import { BigButton, BigLink, RowLink } from "../../shared/ui/Big";
import { HeroScreen } from "../../shared/ui/HeroScreen";
import { useSavedWords } from "../../shared/words/store";

/** «Мови»: відео з клікабельними субтитрами (пісні й словник додаються наступними зрізами). */
export function LanguagesScreen() {
  const t = useT();
  const navigate = useNavigate();
  const due = useDueCards();
  const words = useSavedWords((s) => s.words.size);
  const refreshWords = useSavedWords((s) => s.refresh);
  useEffect(() => void refreshWords(), [refreshWords]);
  const [recent, setRecent] = useState<RecentItem[] | null>(null);
  useEffect(() => {
    recentMedia(5)
      .then(setRecent)
      .catch(() => setRecent([]));
  }, []);

  const watch = (item: RecentItem) => {
    openRecent(item);
    void navigate({ to: "/languages/watch" });
  };
  const last = recent?.find((r) => !r.finished);
  const rest = recent?.filter((r) => r !== last).slice(0, 3) ?? [];

  return (
    <HeroScreen art="song" title={t("nav.languages")}>
      {!recent ? (
        <Skeleton className="h-28 w-full" />
      ) : last ? (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="line-clamp-2 t-title-lg break-words">{last.title}</h2>
            <p className="t-body-md text-on-surface-variant tabular-nums">
              {t("home.stoppedAt", { time: formatTimecode(last.positionMs) })}
            </p>
          </div>
          <BigButton onClick={() => watch(last)}>{t("home.continueWatching")}</BigButton>
          <BigLink to="/languages/watch" tone="quiet" icon="add">
            {t("languages.openOther")}
          </BigLink>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="t-title-lg">{t("languages.videoTitle")}</h2>
            <p className="t-body-md text-on-surface-variant">{t("languages.videoHint")}</p>
          </div>
          <BigLink to="/languages/watch">{t("languages.openVideo")}</BigLink>
        </>
      )}
      <ReviewRow count={due} />
      {words > 0 && (
        <RowLink to="/languages/words" icon="dictionary" title={t("words.title")} aside={words} />
      )}
      {rest.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rest.map((item) => (
            <li key={item.episodeId}>
              <button
                type="button"
                onClick={() => watch(item)}
                className="flex min-h-14 w-full items-center gap-3 rounded-btn bg-surface px-4.5 py-3 text-left transition-state mouse:hover:bg-surface-high"
              >
                <span className="min-w-0 flex-1 truncate t-title-md">{item.title}</span>
                <span className="t-body-md text-on-surface-variant tabular-nums">
                  {item.finished ? t("player.recentWatched") : formatTimecode(item.positionMs)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </HeroScreen>
  );
}
