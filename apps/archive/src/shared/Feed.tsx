import { BookmarkSimple } from "@phosphor-icons/react";
import type { ItemEntry } from "@study/vault";
import { useState } from "react";
import { href } from "../app/route";
import { useI18n } from "../i18n";
import { fileSrc } from "../platform";
import { groupByDay, hostOf, thumbnailOf, timeLabel } from "./feed";
import { kindIcon } from "./icons";

/** Стрічка по днях: великі закріплені назви днів, рядки без карток (design.md Share-Archive). */
export function Feed({ entries }: { entries: ItemEntry[] }) {
  const { t, locale } = useI18n();
  const sections = groupByDay(entries, new Date(), locale, {
    today: t("day.today"),
    yesterday: t("day.yesterday"),
  });
  return (
    <div className="flex flex-col pb-32">
      {sections.map((s) => (
        <section key={s.key} aria-label={`${s.label}, ${s.date}`}>
          <header className="sticky top-0 z-10 flex items-baseline gap-3 bg-bg px-page pt-8 pb-4">
            <h2 className="t-day min-w-0 flex-1 truncate text-on-surface">{s.label}</h2>
            <span className="t-preview text-on-surface-variant">{s.date}</span>
            <span className="t-meta text-on-surface-muted">{s.entries.length}</span>
          </header>
          <ul>
            {s.entries.map((e, i) => (
              <Row key={e.item.id} entry={e} first={i === 0} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Row({ entry, first }: { entry: ItemEntry; first: boolean }) {
  const { t } = useI18n();
  const item = entry.item;
  const Glyph = kindIcon(item);
  const title = entry.title;
  const preview = entry.preview;
  const host = hostOf(item.url);
  const files = item.media.filter((m) => m.role !== "thumbnail" && !m.isSubtitles).length;
  const pending = Object.values(item.status).some((s) => s === "pending" || s === "running");
  const thumb = thumbnailOf(entry);
  const src = thumb ? fileSrc(thumb.absolutePath) : null;

  return (
    <li>
      <a
        href={href({ tab: "item", id: item.id })}
        className="flex gap-4 pl-page transition-state hover:bg-surface"
      >
        <Glyph size={24} className="mt-4 shrink-0 text-on-surface-muted" aria-hidden />
        <div
          className={
            first
              ? "flex min-w-0 flex-1 gap-4 py-3 pr-page"
              : "flex min-w-0 flex-1 gap-4 border-outline-variant border-t py-4 pr-page"
          }
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {title ? (
              <>
                <p className="t-title line-clamp-2 text-on-surface">{title}</p>
                {preview && preview !== title && (
                  <p className="t-preview line-clamp-3 whitespace-pre-line text-on-surface-variant">
                    {preview}
                  </p>
                )}
              </>
            ) : (
              <p className="t-title line-clamp-5 whitespace-pre-line text-on-surface">{preview}</p>
            )}
            {item.userNote && (
              <p className="t-preview mt-1 text-on-surface-variant italic">{item.userNote}</p>
            )}
            <p className="t-meta mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-on-surface-muted">
              <span>{timeLabel(item.createdAt)}</span>
              {host && <span>{host}</span>}
              {files > 0 && <span>{t("inbox.files", { count: files })}</span>}
              {pending && <span>{t("inbox.pending")}</span>}
              {item.pinned && (
                <BookmarkSimple
                  size={14}
                  weight="fill"
                  className="text-on-surface"
                  aria-label={t("inbox.bookmarked")}
                />
              )}
            </p>
          </div>
          {src && <Thumb src={src} />}
        </div>
      </a>
    </li>
  );
}

function Thumb({ src }: { src: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setOk(false)}
      className="size-thumb shrink-0 rounded-lg bg-surface-high object-cover"
    />
  );
}
