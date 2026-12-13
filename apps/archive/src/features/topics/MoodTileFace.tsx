import { ImageSquare, Play, VideoCamera } from "@phosphor-icons/react";
import { useI18n } from "../../i18n";
import { type MoodTile, tileName } from "../../shared/moodboard";

/** Вміст плитки: картинка (або заглушка без файлу, напр. у браузерному mock) і значок play. */
export function TileFace({
  tile,
  src,
  showName = true,
}: {
  tile: MoodTile;
  src: string | null;
  showName?: boolean;
}) {
  const { t } = useI18n();
  const Placeholder = tile.isVideo ? VideoCamera : ImageSquare;
  return (
    <span className="relative flex size-full items-center justify-center">
      {src ? (
        <img src={src} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
      ) : (
        <span className="flex flex-col items-center gap-2 px-2 text-on-surface-muted">
          <Placeholder size={32} weight="light" aria-hidden />
          {showName && (
            <span className="t-meta max-w-full truncate">
              {tileName(tile) || t("mood.noPreview")}
            </span>
          )}
        </span>
      )}
      {tile.isVideo && (
        <span className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-scrim text-on-surface">
          <Play size={16} weight="fill" aria-hidden />
        </span>
      )}
    </span>
  );
}
