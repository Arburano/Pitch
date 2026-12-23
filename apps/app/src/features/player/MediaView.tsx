import { useEffect, useRef } from "react";
import type { VideoSource } from "../../shared/media/sourceStore";
import {
  htmlVideoController,
  type MediaController,
  youTubeController,
  youTubeEmbedUrl,
} from "./media";

/**
 * Поверхня відео: `<video>` або iframe YouTube. Контролер створюється після монтування
 * і передається нагору; при зміні джерела старий знищується.
 */
export function MediaView({
  source,
  title,
  onController,
  onSurfaceClick,
}: {
  source: VideoSource;
  title: string;
  onController: (c: MediaController | null) => void;
  onSurfaceClick: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let controller: MediaController | null = null;
    if (source.kind === "youtube" && frameRef.current) {
      controller = youTubeController(frameRef.current);
    } else if (source.kind !== "youtube" && videoRef.current) {
      controller = htmlVideoController(videoRef.current, source.url, source.kind === "hls");
    }
    onController(controller);
    return () => {
      controller?.destroy();
      onController(null);
    };
  }, [source, onController]);

  if (source.kind === "youtube") {
    return (
      <iframe
        ref={frameRef}
        title={title}
        src={youTubeEmbedUrl(source.youtubeId, source.start, window.location.origin)}
        // власний origin YouTube всередині iframe; наш документ йому недоступний
        sandbox="allow-scripts allow-same-origin allow-presentation"
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        className="h-full w-full border-0 bg-surface-lowest"
      />
    );
  }
  return (
    // biome-ignore lint/a11y/useMediaCaption: субтитри показує власний клікабельний рядок
    <video
      ref={videoRef}
      playsInline
      preload="metadata"
      onClick={onSurfaceClick}
      className="h-full w-full bg-surface-lowest object-contain"
    />
  );
}
