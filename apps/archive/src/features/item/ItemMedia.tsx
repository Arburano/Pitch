import { ArrowSquareOut } from "@phosphor-icons/react";
import type { ItemEntry, MediaFile } from "@study/vault";
import { useRef, useState } from "react";
import { useT } from "../../i18n";
import { fileSrc } from "../../platform";
import { fileIcon } from "../../shared/icons";
import { formatDuration, formatSpeed, SPEEDS } from "../../shared/itemView";
import { Row } from "../../shared/list";

export const videoOf = (entry: ItemEntry): MediaFile | undefined =>
  entry.item.media.find((m) => m.isVideo);

const thumbOnly = (entry: ItemEntry): MediaFile | undefined =>
  entry.item.media.find((m) => m.role === "thumbnail");

/** Відео з керуванням і вибором швидкості; без відео — мініатюра. Нічого, якщо немає ні того, ні того. */
export function ItemCover({ entry, onOpen }: { entry: ItemEntry; onOpen(path: string): void }) {
  const video = videoOf(entry);
  const thumb = thumbOnly(entry);
  const poster = thumb ? fileSrc(thumb.absolutePath) : null;
  if (video)
    return (
      <VideoPlayer
        video={video}
        poster={poster}
        duration={entry.item.durationSec}
        onOpen={onOpen}
      />
    );
  return poster ? <Picture src={poster} /> : null;
}

function VideoPlayer({
  video,
  poster,
  duration,
  onOpen,
}: {
  video: MediaFile;
  poster: string | null;
  duration: number | undefined;
  onOpen(path: string): void;
}) {
  const t = useT();
  const ref = useRef<HTMLVideoElement>(null);
  const [speed, setSpeed] = useState(1);
  const [failed, setFailed] = useState(false);
  const src = fileSrc(video.absolutePath);
  if (!src) return null;
  if (failed) {
    return (
      <div className="flex flex-col gap-1">
        <Row title={t("item.cannotPlay")} />
        <Row
          icon={ArrowSquareOut}
          title={t("item.openOther")}
          onClick={() => onOpen(video.absolutePath)}
        />
      </div>
    );
  }
  const pick = (s: number) => {
    setSpeed(s);
    if (ref.current) ref.current.playbackRate = s;
  };
  return (
    <div className="flex flex-col gap-2">
      <video
        ref={ref}
        controls
        preload="metadata"
        src={src}
        poster={poster ?? undefined}
        onError={() => setFailed(true)}
        className="max-h-[70dvh] w-full bg-surface-high"
      >
        <track kind="captions" />
      </video>
      <div className="flex flex-wrap items-center gap-2 px-page" title={t("item.speed")}>
        {duration !== undefined && (
          <span className="t-meta text-on-surface-muted">{formatDuration(duration)}</span>
        )}
        <span className="flex-1" />
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === speed}
            onClick={() => pick(s)}
            className={
              s === speed
                ? "t-label min-h-11 min-w-11 rounded-full bg-surface-high px-3 text-on-surface"
                : "t-label min-h-11 min-w-11 rounded-full px-3 text-on-surface-muted transition-state hover:text-on-surface"
            }
          >
            {formatSpeed(s)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Picture({ src }: { src: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setOk(false)}
      className="w-full bg-surface-high"
    />
  );
}

/** Зображення запису (не мініатюри) на всю ширину; помилка — порожньо. */
export function ItemImages({ entry }: { entry: ItemEntry }) {
  const images = entry.item.media.filter((m) => m.isImage && m.role !== "thumbnail");
  return (
    <>
      {images.map((m) => {
        const src = fileSrc(m.absolutePath);
        return src ? <Picture key={m.file} src={src} /> : null;
      })}
    </>
  );
}

const SIZES = ["B", "KB", "MB", "GB"];
function formatBytes(n: number): string {
  let v = n;
  let i = 0;
  while (v >= 1024 && i < SIZES.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : v.toFixed(1)} ${SIZES[i]}`;
}

/** Файли: усе, крім зображень, субтитрів і відео; тап відкриває системним застосунком. */
export function ItemFiles({ entry, onOpen }: { entry: ItemEntry; onOpen(path: string): void }) {
  const files = entry.item.media.filter(
    (m) => !m.isImage && !m.isSubtitles && m.role !== "video" && !m.isVideo,
  );
  if (files.length === 0) return null;
  return (
    <div className="flex flex-col">
      {files.map((m) => (
        <Row
          key={m.file}
          icon={fileIcon(m)}
          title={m.name}
          value={m.bytes !== undefined ? formatBytes(m.bytes) : undefined}
          onClick={() => onOpen(m.absolutePath)}
        />
      ))}
    </div>
  );
}
