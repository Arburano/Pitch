import { useEffect, useRef, useState } from "react";
import type { MediaController } from "../../shared/media/controller";
import { logWatchTime, openMedia, saveProgress } from "../../shared/media/history";
import type { VideoSource } from "../../shared/media/sourceStore";

const SAVE_EVERY_MS = 10_000;
/** Хвилини перегляду пишуться в журнал порціями, щоб не плодити рядки. */
const LOG_CHUNK_MS = 5 * 60_000;

/**
 * Позиція перегляду в БД: при відкритті — продовжити з місця, де зупинились; під час
 * перегляду — зберігати раз на 10 с, на паузі й при виході. Час перегляду — у журнал активності.
 */
export function useWatchProgress(
  video: VideoSource | null,
  media: MediaController | null,
  playing: boolean,
) {
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  const [resumeMs, setResumeMs] = useState<number | null>(null);
  /** Позицію відновлено (або нема чого відновлювати) — тепер можна зберігати. */
  const ready = useRef(false);
  const watched = useRef(0);
  const playingSince = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    ready.current = false;
    setEpisodeId(null);
    setResumeMs(null);
    if (video)
      void openMedia(video)
        .then((opened) => {
          if (!alive) return;
          setEpisodeId(opened.episodeId);
          setResumeMs(opened.resumeMs);
          if (opened.resumeMs === null) ready.current = true;
        })
        .catch(() => {
          // БД недоступна — плеєр працює й без історії.
        });
    return () => {
      alive = false;
    };
  }, [video]);

  // Перемотати на збережену позицію, щойно відома тривалість.
  useEffect(() => {
    if (!media || resumeMs === null || ready.current) return;
    const apply = () => {
      if (ready.current) return;
      media.seek(resumeMs / 1000);
      ready.current = true;
    };
    if (media.duration > 0) {
      apply();
      return;
    }
    return media.on("meta", apply);
  }, [media, resumeMs]);

  const latest = useRef({ episodeId, media });
  latest.current = { episodeId, media };

  useEffect(() => {
    const save = () => {
      const { episodeId: id, media: m } = latest.current;
      // Тривалість 0 — програвач не відповідає (YouTube без зв'язку): позиція невідома.
      if (!id || !m || !ready.current || m.duration <= 0) return;
      void saveProgress(id, m.currentTime * 1000, m.duration * 1000).catch(() => undefined);
    };
    const flushWatched = (force: boolean) => {
      if (playingSince.current !== null) {
        watched.current += Date.now() - playingSince.current;
        playingSince.current = playing ? Date.now() : null;
      }
      const id = latest.current.episodeId;
      if (id && (force || watched.current >= LOG_CHUNK_MS)) {
        void logWatchTime(id, watched.current).catch(() => undefined);
        watched.current = 0;
      }
    };

    if (playing) {
      playingSince.current = Date.now();
      const timer = setInterval(() => {
        save();
        flushWatched(false);
      }, SAVE_EVERY_MS);
      return () => {
        clearInterval(timer);
        save();
        flushWatched(false);
        playingSince.current = null;
      };
    }
    return undefined;
  }, [playing]);

  // Вихід з плеєра чи інше відео — дописати час перегляду (позицію зберігає ефект вище).
  // biome-ignore lint/correctness/useExhaustiveDependencies: очищення має спрацювати саме при зміні відео
  useEffect(
    () => () => {
      const { episodeId: id } = latest.current;
      if (id && watched.current > 0) void logWatchTime(id, watched.current).catch(() => undefined);
      watched.current = 0;
    },
    [video],
  );

  return {
    episodeId,
    /** Продовжено з цієї позиції (мс) — для підказки «З початку». */
    resumedFromMs: resumeMs,
    restart: () => {
      media?.seek(0);
      setResumeMs(null);
    },
  };
}
