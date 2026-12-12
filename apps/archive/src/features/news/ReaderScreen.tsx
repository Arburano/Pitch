import { ArrowSquareOut, Check, FloppyDisk } from "@phosphor-icons/react";
import type { FeedEntry, FetchedPage } from "@study/providers";
import { Skeleton } from "@study/ui";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";
import { hostOf } from "../../shared/feed";
import { newsPages, readerBlocks, readerContent } from "../../shared/news";
import { IconAction, ScreenTitle } from "../../shared/ui";

type Load = { status: "loading" } | { status: "failed" } | { status: "ready"; page: FetchedPage };

/** Читання статті всередині додатка: текст сторінки не зберігається, лише завантажується при відкритті. */
export function ReaderScreen({
  entry,
  sourceName,
  onBack,
  saved,
  onSave,
}: {
  entry: FeedEntry;
  sourceName: string;
  onBack(): void;
  saved: boolean;
  onSave(): void;
}) {
  const { t, locale } = useI18n();
  const { state } = useArchive();
  const platform = state.status === "ready" ? state.platform : null;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [imageOk, setImageOk] = useState(true);

  useEffect(() => {
    if (!platform) return;
    let alive = true;
    setLoad({ status: "loading" });
    setImageOk(true);
    void (async () => {
      try {
        const page = await (await newsPages(platform)).fetch(entry.url);
        if (alive) setLoad({ status: "ready", page });
      } catch (e) {
        console.error("Could not load the article", e);
        if (alive) setLoad({ status: "failed" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [entry.url, platform]);

  const content = readerContent(
    entry,
    sourceName,
    load.status === "ready" ? load.page : null,
    locale,
  );
  const host = hostOf(entry.url);
  const openExternal = () => void platform?.openUrl(entry.url);

  return (
    <>
      <ScreenTitle
        title={content.title}
        size="small"
        onBack={onBack}
        backLabel={t("news.reader.back")}
        actions={
          <>
            <IconAction
              icon={saved ? Check : FloppyDisk}
              label={saved ? t("news.saved") : t("news.save")}
              disabled={saved}
              onClick={onSave}
            />
            <IconAction
              icon={ArrowSquareOut}
              label={t("news.openBrowser")}
              onClick={openExternal}
            />
          </>
        }
      />
      <article className="flex flex-col gap-4 px-page pb-32 select-text">
        <h2 className="t-headline text-on-surface">{content.title}</h2>
        {content.meta && <p className="t-meta text-on-surface-muted">{content.meta}</p>}
        {content.image && imageOk && (
          <img
            src={content.image}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setImageOk(false)}
            className="w-full rounded-lg bg-surface-high object-cover"
          />
        )}
        {load.status === "failed" && (
          <p role="status" className="t-preview text-on-surface-variant">
            {t("news.readerFailed")}
          </p>
        )}
        {load.status === "loading" && content.body === "" ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : (
          readerBlocks(content.body).map((b, i) => {
            const key = `${i}-${b.kind}`;
            switch (b.kind) {
              case "heading":
                return (
                  <h3 key={key} className="t-title text-on-surface">
                    {b.text}
                  </h3>
                );
              case "quote":
                return (
                  <blockquote
                    key={key}
                    className="t-body border-outline border-l-2 pl-4 text-on-surface-variant"
                  >
                    {b.text}
                  </blockquote>
                );
              case "list":
                return (
                  <ul key={key} className="t-body list-disc pl-6 text-on-surface-variant">
                    {b.items.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                );
              default:
                return (
                  <p key={key} className="t-body whitespace-pre-line text-on-surface-variant">
                    {b.text}
                  </p>
                );
            }
          })
        )}
        {host && (
          <button
            type="button"
            onClick={openExternal}
            className="t-label flex min-h-11 items-center gap-2 self-start text-on-surface-variant transition-state hover:text-on-surface"
          >
            <ArrowSquareOut size={18} aria-hidden />
            {host}
          </button>
        )}
      </article>
    </>
  );
}
