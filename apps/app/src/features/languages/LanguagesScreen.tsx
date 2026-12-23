import { formatTimecode } from "@study/core";
import { Icon, Skeleton } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ReviewRow, useDueCards } from "../../shared/cards/ReviewRow";
import { useT } from "../../shared/i18n";
import { recentMedia } from "../../shared/media/history";
import { openRecent } from "../../shared/media/openRecent";
import { loadSongs } from "../../shared/songs/store";
import { BigButton, BigLink, RowLink } from "../../shared/ui/Big";
import { HeroScreen } from "../../shared/ui/HeroScreen";
import { useSavedWords } from "../../shared/words/store";

interface Item {
  key: string;
  kind: "video" | "song";
  title: string;
  detail: string;
  at: number;
  finished: boolean;
  open: () => void;
}

/** «Мови»: продовжити останнє, нове відео чи пісня, повторення й словник. */
export function LanguagesScreen() {
  const t = useT();
  const navigate = useNavigate();
  const due = useDueCards();
  const words = useSavedWords((s) => s.words.size);
  const refreshWords = useSavedWords((s) => s.refresh);
  const [items, setItems] = useState<Item[] | null>(null);

  useEffect(() => void refreshWords(), [refreshWords]);
  useEffect(() => {
    Promise.all([recentMedia(6), loadSongs()])
      .then(([videos, songs]) =>
        setItems(
          [
            ...videos.map(
              (v): Item => ({
                key: v.episodeId,
                kind: "video",
                title: v.title,
                detail: v.finished
                  ? t("player.recentWatched")
                  : t("home.stoppedAt", { time: formatTimecode(v.positionMs) }),
                at: v.lastWatchedAt,
                finished: v.finished,
                open: () => {
                  openRecent(v);
                  void navigate({ to: "/languages/watch" });
                },
              }),
            ),
            ...songs.map(
              (s): Item => ({
                key: s.id,
                kind: "song",
                title: s.title,
                detail: s.artist || t("songs.song"),
                at: s.openedAt,
                finished: false,
                open: () =>
                  void navigate({ to: "/languages/song/$songId", params: { songId: s.id } }),
              }),
            ),
          ].sort((a, b) => b.at - a.at),
        ),
      )
      .catch(() => setItems([]));
  }, [navigate, t]);

  const last = items?.find((i) => !i.finished);
  const rest = items?.filter((i) => i !== last).slice(0, 6) ?? [];

  return (
    <HeroScreen art="song" title={t("nav.languages")}>
      {!items ? (
        <Skeleton className="h-28 w-full" />
      ) : last ? (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="line-clamp-2 t-title-lg break-words">{last.title}</h2>
            <p className="t-body-md text-on-surface-variant tabular-nums">{last.detail}</p>
          </div>
          <BigButton onClick={last.open}>
            {t(last.kind === "song" ? "languages.openSong" : "home.continueWatching")}
          </BigButton>
          <div className="grid grid-cols-2 gap-3">
            <BigLink to="/languages/watch" tone="quiet" icon="add">
              {t("languages.video")}
            </BigLink>
            <BigLink to="/languages/song" tone="quiet" icon="add">
              {t("languages.song")}
            </BigLink>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="t-title-lg">{t("languages.videoTitle")}</h2>
            <p className="t-body-md text-on-surface-variant">{t("languages.videoHint")}</p>
          </div>
          <BigLink to="/languages/watch">{t("languages.openVideo")}</BigLink>
          <BigLink to="/languages/song" tone="quiet">
            {t("songs.add")}
          </BigLink>
        </>
      )}
      <ReviewRow count={due} />
      {words > 0 && (
        <RowLink to="/languages/words" icon="dictionary" title={t("words.title")} aside={words} />
      )}
      {rest.length > 0 && (
        <ul className="flex flex-col">
          {rest.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                onClick={item.open}
                className="-mx-3 flex min-h-14 w-[calc(100%+24px)] items-center gap-4 rounded-btn px-4 py-2 text-left transition-state mouse:hover:bg-surface"
              >
                <Icon
                  name={item.kind === "song" ? "music_note" : "movie"}
                  size={24}
                  className="text-on-surface-variant"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate t-title-md">{item.title}</span>
                  <span className="truncate t-body-md text-on-surface-variant tabular-nums">
                    {item.detail}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </HeroScreen>
  );
}
