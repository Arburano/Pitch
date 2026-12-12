import {
  ArrowSquareOut,
  ArrowsClockwise,
  Check,
  FloppyDisk,
  ListBullets,
  Newspaper,
} from "@phosphor-icons/react";
import { DIGEST_PERIODS, type DigestPeriod, entriesForPeriod } from "@study/inbox";
import type { FeedEntry } from "@study/providers";
import { cn, Skeleton } from "@study/ui";
import type { Source } from "@study/vault";
import { useEffect, useMemo, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";
import { timeLabel } from "../../shared/feed";
import { groupNewsByDay } from "../../shared/news";
import { Empty, IconAction, ScreenTitle } from "../../shared/ui";
import { DigestCard } from "./DigestCard";
import { ReaderScreen } from "./ReaderScreen";
import { PresetRows } from "./SourcesScreen";
import { sourceIcon } from "./sourceIcon";
import { useNews } from "./useNews";
import { NoticeBar, useSaveEntry } from "./useSave";

/** Новини: стрічка з джерел за період, AI-дайджест, рідер і «Зберегти в архів». Кеш — не архів. */
export function NewsScreen() {
  const { t, locale } = useI18n();
  const { state } = useArchive();
  const news = useNews();
  const saver = useSaveEntry();
  const [period, setPeriod] = useState<DigestPeriod>("day");
  const [reading, setReading] = useState<FeedEntry | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: одне оновлення при відкритті, коли vault готовий
  useEffect(() => {
    if (news.ready) void news.refreshIfStale();
  }, [news.ready]);

  const now = new Date();
  const entries = useMemo(
    () => entriesForPeriod(news.cache.entries, period, new Date()),
    [news.cache.entries, period],
  );
  const names = useMemo(() => new Map((news.sources ?? []).map((s) => [s.id, s])), [news.sources]);

  if (state.status === "error") {
    return (
      <>
        <ScreenTitle title={t("news.title")} />
        <Empty icon={Newspaper} title={t("news.error", { message: state.message })} />
      </>
    );
  }
  if (!news.ready || news.sources === null) {
    return (
      <>
        <ScreenTitle title={t("news.title")} />
        <div className="flex flex-col gap-3 px-page pt-4" aria-busy="true">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </>
    );
  }

  if (reading) {
    return (
      <>
        <ReaderScreen
          entry={reading}
          sourceName={names.get(reading.sourceId)?.name ?? ""}
          onBack={() => setReading(null)}
          saved={saver.isSaved(reading.url)}
          onSave={() => saver.save(reading, names.get(reading.sourceId)?.name)}
        />
        <NoticeBar notice={saver.notice} />
      </>
    );
  }

  const failed = news.sources.filter((s) => s.enabled && news.cache.errors[s.id] !== undefined);
  const title = (
    <ScreenTitle
      title={t("news.title")}
      actions={
        <>
          <IconAction
            icon={ArrowsClockwise}
            label={t("news.refresh")}
            disabled={news.refreshing}
            onClick={() => void news.refresh()}
            className={cn(news.refreshing && "animate-spin")}
          />
          <IconAction
            icon={ListBullets}
            label={t("news.sources")}
            onClick={() => go({ tab: "news", view: "sources" })}
          />
        </>
      }
    />
  );

  if (news.sources.length === 0) {
    return (
      <>
        {title}
        <Empty
          icon={Newspaper}
          title={t("news.empty.title")}
          description={t("news.empty.description")}
        />
        <div className="pb-32">
          <PresetRows sources={news.sources} onAdd={(p) => news.addSource(p)} />
        </div>
      </>
    );
  }

  const digest = news.cache.digests.find((d) => d.period === period) ?? null;
  const days = groupNewsByDay(entries, now, locale, {
    today: t("day.today"),
    yesterday: t("day.yesterday"),
  });
  const updated = news.cache.fetchedAt ? timeLabel(new Date(news.cache.fetchedAt)) : null;

  return (
    <>
      {title}
      {(updated || failed.length > 0 || news.refreshError) && (
        <p className="t-meta flex flex-col gap-1 px-page pb-2 text-on-surface-muted">
          {news.refreshError && <span role="alert">{news.refreshError}</span>}
          {updated && <span>{t("news.updated", { time: updated })}</span>}
          {failed.length > 0 && (
            <span>{t("news.failed", { names: failed.map((s) => s.name).join(", ") })}</span>
          )}
        </p>
      )}
      <div
        role="tablist"
        aria-label={t("news.title")}
        className="flex flex-wrap gap-2 px-page py-2"
      >
        {DIGEST_PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={p === period}
            onClick={() => setPeriod(p)}
            className={cn(
              "t-label min-h-11 rounded-full px-4 transition-state",
              p === period
                ? "bg-on-surface text-bg"
                : "border border-outline-variant text-on-surface hover:bg-surface-high",
            )}
          >
            {t(`news.period.${p}`)}
          </button>
        ))}
      </div>
      <DigestCard
        digest={digest}
        digesting={news.digesting?.period === period ? news.digesting.count : null}
        problem={news.digestProblem}
        disabled={entries.length === 0 || news.digesting !== null}
        onMake={() => void news.makeDigest(period)}
        onOpenEntry={(url) => {
          const e = news.cache.entries.find((x) => x.url === url);
          if (e) setReading(e);
          else if (state.status === "ready") void state.platform.openUrl(url);
        }}
      />
      {days.length === 0 ? (
        <p className="t-preview px-page py-8 text-on-surface-variant">{t("news.period.empty")}</p>
      ) : (
        <div className="flex flex-col pb-32">
          {days.map((d) => (
            <section key={d.key} aria-label={`${d.label}, ${d.date}`}>
              <header className="sticky top-0 z-10 flex items-baseline gap-3 bg-bg px-page pt-8 pb-4">
                <h2 className="t-day min-w-0 flex-1 truncate text-on-surface">{d.label}</h2>
                <span className="t-preview text-on-surface-variant">{d.date}</span>
                <span className="t-meta text-on-surface-muted">{d.entries.length}</span>
              </header>
              <ul>
                {d.entries.map((e, i) => (
                  <NewsRow
                    key={e.url}
                    entry={e}
                    source={names.get(e.sourceId)}
                    first={i === 0}
                    saved={saver.isSaved(e.url)}
                    onRead={() => setReading(e)}
                    onSave={() => saver.save(e, names.get(e.sourceId)?.name)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <NoticeBar notice={saver.notice} />
    </>
  );
}

function NewsRow({
  entry,
  source,
  first,
  saved,
  onRead,
  onSave,
}: {
  entry: FeedEntry;
  source: Source | undefined;
  first: boolean;
  saved: boolean;
  onRead(): void;
  onSave(): void;
}) {
  const { t } = useI18n();
  const { state } = useArchive();
  const Glyph = sourceIcon(source?.type);
  const openExternal = () => {
    if (state.status === "ready") void state.platform.openUrl(entry.url);
  };
  return (
    <li className="flex gap-4 pl-page transition-state hover:bg-surface">
      <Glyph size={24} className="mt-4 shrink-0 text-on-surface-muted" aria-hidden />
      <div
        className={cn(
          "flex min-w-0 flex-1 items-start gap-2 pr-2",
          first ? "py-3" : "border-outline-variant border-t py-4",
        )}
      >
        <button
          type="button"
          onClick={onRead}
          className="flex min-w-0 flex-1 flex-col gap-1 text-left"
        >
          <span className="t-title line-clamp-3 text-on-surface">{entry.title}</span>
          {entry.summary && entry.summary !== entry.title && (
            <span className="t-preview line-clamp-2 text-on-surface-variant">{entry.summary}</span>
          )}
          <span className="t-meta mt-1 flex flex-wrap gap-x-4 text-on-surface-muted">
            {entry.publishedAt && <span>{timeLabel(entry.publishedAt)}</span>}
            {source && <span>{source.name}</span>}
          </span>
        </button>
        <div className="flex shrink-0 flex-col">
          <IconAction
            icon={saved ? Check : FloppyDisk}
            label={saved ? t("news.saved") : t("news.save")}
            disabled={saved}
            onClick={onSave}
          />
          <IconAction icon={ArrowSquareOut} label={t("news.open")} onClick={openExternal} />
        </div>
      </div>
    </li>
  );
}
