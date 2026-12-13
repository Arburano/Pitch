import { saveNewsEntry } from "@study/inbox";
import type { FeedEntry } from "@study/providers";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { errorText, useArchive } from "../../shared/data";
import type { Notice } from "../../shared/Notice";

export { type Notice, NoticeBar } from "../../shared/Notice";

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
