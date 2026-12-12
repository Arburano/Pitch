import { saveNewsEntry } from "@study/inbox";
import type { FeedEntry } from "@study/providers";
import { useEffect, useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorText, useArchive } from "../../shared/data";

export interface Notice {
  text: string;
  /** Item to link to ("Already in the archive" → the existing record). */
  id?: string;
}

/** Save to archive from a feed row or the reader: duplicate check by canonical URL, then normal processing. */
export function useSaveEntry() {
  const { t } = useI18n();
  const { state, saved } = useArchive();
  const [done, setDone] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 7000);
    return () => clearTimeout(timer);
  }, [notice]);

  const save = async (entry: FeedEntry, sourceName?: string) => {
    if (state.status !== "ready") return;
    try {
      const r = await saveNewsEntry(state.vault, entry, sourceName);
      setDone((d) => ({ ...d, [entry.url]: r.id }));
      setNotice({
        text: r.type === "duplicate" ? t("news.duplicate") : t("news.saved"),
        id: r.id,
      });
      if (r.type === "created") await saved();
    } catch (e) {
      setNotice({ text: errorText(t, e) });
    }
  };

  return { save, isSaved: (url: string) => url in done, notice, dismiss: () => setNotice(null) };
}

/** Короткий статус знизу: що вийшло, з переходом до запису. */
export function NoticeBar({ notice }: { notice: Notice | null }) {
  const { t } = useI18n();
  if (!notice) return null;
  return (
    <output className="t-label fixed inset-x-4 bottom-28 z-30 mx-auto flex max-w-content items-center justify-between gap-4 rounded-lg bg-surface-highest px-4 py-3 text-on-surface">
      <span>{notice.text}</span>
      {notice.id && (
        <a
          href={href({ tab: "item", id: notice.id })}
          className="shrink-0 underline underline-offset-4"
        >
          {t("news.openItem")}
        </a>
      )}
    </output>
  );
}
