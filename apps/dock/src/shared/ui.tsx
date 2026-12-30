import { type IndexRecord, KINDS, type Kind } from "@study/search";
import { cn, Icon } from "@study/ui";
import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { useDock } from "./dock";
import { clock, fileName } from "./format";
import type { Shown } from "./peers";

export const KIND_ICON: Record<Kind, string> = {
  photo: "image",
  video: "videocam",
  audio: "graphic_eq",
  document: "description",
  file: "folder",
};

export const KIND_TEXT: Record<Kind, string> = {
  photo: "text-kind-photo",
  video: "text-kind-video",
  audio: "text-kind-audio",
  document: "text-kind-document",
  file: "text-kind-file",
};

const KIND_LINE: Record<Kind, string> = {
  photo: "border-kind-photo",
  video: "border-kind-video",
  audio: "border-kind-audio",
  document: "border-kind-document",
  file: "border-kind-file",
};

export function KindTabs({
  value,
  counts,
  onChange,
}: {
  value: Kind;
  counts: Record<Kind, number>;
  onChange(kind: Kind): void;
}) {
  const { t, locale } = useI18n();
  return (
    <div role="tablist" className="flex min-w-0 flex-1 compact:justify-between expanded:gap-2">
      {KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          role="tab"
          aria-selected={kind === value}
          onClick={() => onChange(kind)}
          className={cn(
            "flex min-h-11 items-center gap-2 border-b-2 px-4 py-3 t-label-lg compact:flex-1 compact:flex-col compact:gap-1 compact:px-0 compact:t-small",
            kind === value
              ? cn(KIND_LINE[kind], "text-on-surface")
              : "border-transparent text-on-surface-variant",
          )}
        >
          <Icon name={KIND_ICON[kind]} className={KIND_TEXT[kind]} />
          {t(`kind.${kind}`)}
          <span className="text-on-surface-muted t-small compact:hidden landscape:hidden">
            {counts[kind].toLocaleString(locale)}
          </span>
        </button>
      ))}
    </div>
  );
}

export function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick(): void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "min-h-9 shrink-0 whitespace-nowrap rounded-full px-4 t-label-lg touch:min-h-11",
        on ? "bg-primary text-on-primary" : "bg-surface-low text-on-surface-variant",
      )}
    >
      {children}
    </button>
  );
}

function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return setUrl(undefined);
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

/** Вміст картки: знімок, уривок тексту, хвиля звуку або значок із назвою. */
export function Preview({ record, at = 0 }: { record: Shown; at?: number }) {
  const { platform } = useDock();
  const { t } = useI18n();
  const thumb = useObjectUrl(record.thumb);
  const visual = record.kind === "photo" || record.kind === "video";
  // Файлу з іншого пристрою тут немає: лише надіслана мініатюра.
  const src = visual ? (thumb ?? (record.remote ? "" : platform.url(record.path))) : "";
  const name = fileName(record.path);

  if (visual && src && (thumb || record.kind === "photo" || platform.mock))
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        decoding="async"
        draggable={false}
        className="size-full object-cover"
      />
    );
  return (
    <div className="flex size-full flex-col justify-end gap-2 bg-surface p-3 text-left">
      {record.kind === "audio" ? (
        <Wave seed={name} />
      ) : (
        <p className="line-clamp-4 min-h-0 flex-1 overflow-hidden pt-10 text-on-surface-variant t-body-md">
          {record.snippets?.[at]}
        </p>
      )}
      <p className="truncate t-label-lg">{name}</p>
      {record.kind === "audio" && at > 0 && (
        <p className="text-on-surface-variant t-small">{t("find.at", { time: clock(at * 10) })}</p>
      )}
    </div>
  );
}

function Wave({ seed }: { seed: string }) {
  return (
    <div aria-hidden="true" className="flex min-h-0 flex-1 items-center gap-1 text-kind-audio">
      {Array.from({ length: 24 }, (_, i) => {
        const h = 18 + ((i * 37 + seed.length * 11) % 60);
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: декоративні смужки
            key={i}
            className="flex-1 rounded-full bg-current"
            style={{ height: `${h}%` }}
          />
        );
      })}
    </div>
  );
}

export function KindBadge({ kind }: { kind: Kind }) {
  return (
    <span className="absolute top-2 left-2 flex size-8 items-center justify-center rounded-md bg-scrim">
      <Icon name={KIND_ICON[kind]} size={18} className={KIND_TEXT[kind]} />
    </span>
  );
}

export function Tile({
  record,
  at,
  selected,
  badge,
  onClick,
}: {
  record: IndexRecord;
  at?: number;
  selected?: boolean;
  badge?: boolean;
  onClick(): void;
}) {
  const { decisions } = useDock();
  const marked = decisions.get(record.path) === "delete";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={fileName(record.path)}
      aria-pressed={selected}
      className={cn(
        "relative aspect-square min-w-0 overflow-hidden rounded-md bg-surface expanded:aspect-4/3",
        selected && "outline-2 outline-accent outline-offset-2",
        marked && "opacity-40",
      )}
    >
      <Preview record={record} at={at ?? 0} />
      {badge && <KindBadge kind={record.kind} />}
    </button>
  );
}
