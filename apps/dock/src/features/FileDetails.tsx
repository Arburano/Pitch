import { Button } from "@study/ui";
import { useI18n } from "../i18n";
import { useDock } from "../shared/dock";
import { fileName, folderName, formatSize } from "../shared/format";
import type { Shown } from "../shared/peers";
import { Preview } from "../shared/ui";

export function FileDetails({ record, onSimilar }: { record: Shown; onSimilar(): void }) {
  const { platform, decisions, decide } = useDock();
  const { t, locale } = useI18n();
  const marked = decisions.get(record.path) === "delete";
  const date = new Date(record.modified).toLocaleString(locale, {
    dateStyle: "long",
    timeStyle: "short",
  });
  return (
    <div className="flex flex-col gap-3">
      <div className="aspect-4/3 overflow-hidden rounded-md">
        <Preview record={record} />
      </div>
      {record.kind === "video" && !record.remote && !platform.mock && (
        // biome-ignore lint/a11y/useMediaCaption: власні відео користувача без субтитрів
        <video src={platform.url(record.path)} controls preload="metadata" className="rounded-md" />
      )}
      {record.kind === "audio" && !record.remote && !platform.mock && (
        // biome-ignore lint/a11y/useMediaCaption: власні записи користувача без субтитрів
        <audio src={platform.url(record.path)} controls preload="metadata" className="w-full" />
      )}
      <h2 className="break-all t-title-md">{fileName(record.path)}</h2>
      <p className="text-on-surface-variant t-body-md">
        {date}
        <br />
        {record.width ? `${record.width}×${record.height} · ` : ""}
        {formatSize(record.size, locale)}
        <br />
        {folderName(record.path)}
      </p>
      {record.error && <p className="text-on-surface-variant t-body-md">{t("file.unread")}</p>}
      {platform.reveal && !record.remote && (
        <Button variant="secondary" onClick={() => void platform.reveal?.(record.path)}>
          {t("file.reveal")}
        </Button>
      )}
      <Button variant="secondary" onClick={onSimilar}>
        {t("file.similar")}
      </Button>
      {record.remote ? (
        <p className="text-center text-on-surface-variant t-body-md">
          {t(record.remote === "phone" ? "file.onPhone" : "file.onComputer")}
        </p>
      ) : marked ? (
        <p className="text-center text-danger t-label-lg">{t("file.marked")}</p>
      ) : (
        <Button variant="secondary" onClick={() => void decide(record.path, "delete")}>
          <span className="text-danger">{t("file.delete")}</span>
        </Button>
      )}
    </div>
  );
}
