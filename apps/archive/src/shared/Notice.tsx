import { href } from "../app/route";
import { useI18n } from "../i18n";

export interface Notice {
  text: string;
  /** Item to link to ("Already in the archive" → the existing record). */
  id?: string;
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
