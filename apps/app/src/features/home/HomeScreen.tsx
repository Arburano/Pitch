import { formatTimecode } from "@study/core";
import { MetaLabel, ProgressBar, Skeleton } from "@study/ui";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ReviewRow, useDueCards } from "../../shared/cards/ReviewRow";
import { useI18n } from "../../shared/i18n";
import { openRecent } from "../../shared/media/openRecent";
import { useSettings } from "../../shared/settings/store";
import { useMinutes } from "../../shared/stats/minutes";
import { CheckRow } from "../../shared/training/CheckRow";
import { ArtTile, BigButton, BigLink } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { HeroScreen } from "../../shared/ui/HeroScreen";
import { loadToday, type TodayData } from "./data";

/** «Сьогодні»: одне, що робити зараз, і два короткі входи. Лише справжні дані з бази. */
export function HomeScreen() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const goal = useSettings((s) => s.goalMinutes);
  const { today, streak } = useMinutes();
  const [data, setData] = useState<TodayData | null>(null);

  useEffect(() => {
    loadToday()
      .then(setData)
      .catch(() => setData({ video: null, book: null, session: [], check: null, course: null }));
  }, []);

  const due = useDueCards();
  const video = data?.video;
  const book = data?.book;
  const session = data?.session ?? [];
  const trained = session.filter((s) => s.done).length;
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });

  return (
    <HeroScreen
      art="books"
      title={t("home.title")}
      actions={<IconLink to="/settings" icon="settings" label={t("nav.settings")} />}
    >
      {!data ? (
        <Skeleton className="h-28 w-full" />
      ) : book ? (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="line-clamp-2 t-title-lg break-words">{book.title}</h2>
            <p className="line-clamp-1 t-body-md text-on-surface-variant tabular-nums">
              {[book.author, t("books.read", { value: Math.round(book.progress * 100) })]
                .filter(Boolean)
                .join(", ")}
            </p>
          </div>
          <BigLink to={`/library/${book.id}`}>
            {t(book.lastReadAt ? "books.continue" : "books.start")}
          </BigLink>
        </>
      ) : video ? (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="line-clamp-2 t-title-lg break-words">{video.title}</h2>
            <p className="t-body-md text-on-surface-variant tabular-nums">
              {t("home.stoppedAt", { time: formatTimecode(video.positionMs) })}
            </p>
          </div>
          <BigButton
            onClick={() => {
              openRecent(video);
              void navigate({ to: "/languages/watch" });
            }}
          >
            {t("home.continueWatching")}
          </BigButton>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="t-title-lg">{t("home.startTitle")}</h2>
            <p className="t-body-md text-on-surface-variant">{t("home.startHint")}</p>
          </div>
          <BigLink to="/library">{t("home.startBook")}</BigLink>
          <BigLink to="/languages/watch" tone="quiet">
            {t("home.startAction")}
          </BigLink>
        </>
      )}
      <ReviewRow count={due} />
      <CheckRow check={data?.check ?? null} onlyDue />
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2 grid">
          <ArtTile to={data?.course?.to ?? "/courses"} art="courses" short>
            {data?.course ? t("home.tileCourse", data.course) : t("home.tileCourses")}
          </ArtTile>
        </div>
        <ArtTile to="/languages" art="song">
          {t("home.tileLanguages")}
        </ArtTile>
        <ArtTile to="/brain" art="brain">
          {trained === 0
            ? t("home.tileBrain")
            : trained === session.length
              ? t("home.tileBrainDone")
              : t("home.tileBrainPart", { done: trained, total: session.length })}
        </ArtTile>
      </div>
      <Link
        to="/progress"
        className="flex flex-col gap-2.5 rounded-btn bg-surface px-4.5 py-3.5 transition-state mouse:hover:bg-surface-high"
      >
        <div className="flex items-baseline justify-between gap-3">
          <span className="t-title-md tabular-nums">
            {t("home.minutesToday", { done: num.format(today), total: goal })}
          </span>
          {streak > 0 && (
            <MetaLabel className="tabular-nums">{t("home.streak", { count: streak })}</MetaLabel>
          )}
        </div>
        <ProgressBar value={today / goal} label={t("goal.title")} />
      </Link>
    </HeroScreen>
  );
}
