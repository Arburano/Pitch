import { type Cue, cueAt, cueBefore, cueStartTime } from "@study/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MediaController } from "./controller";

export interface Playback {
  playing: boolean;
  /** Поточна репліка (-1 — між репліками). Оновлюється лише при зміні. */
  cueIndex: number;
  /** Остання репліка, що вже почалась (для «повторити» в паузі між репліками). */
  lastCueIndex: number;
  /** Час, округлений до секунди, — для таймкоду й прогресу (не на кожен кадр). */
  second: number;
  duration: number;
  error: boolean;
  /** Відео грає, але програвач не відповідає (вбудований YouTube у деяких WebView). */
  unlinked: boolean;
  toggle: () => void;
  pause: () => void;
  play: () => void;
  seek: (ms: number) => void;
  repeat: () => void;
  step: (delta: 1 | -1) => void;
}

/** Що робити в кінці репліки. */
export type AfterCue = "continue" | "pause" | "loop";

/**
 * Стан відтворення для субтитрів. Репліку відстежує цикл requestAnimationFrame під час
 * відтворення (≈16 мс, а не 250 мс `timeupdate`), але React-стан змінюється лише
 * при переході на іншу репліку або іншу секунду — рядок субтитрів не ререндериться щокадру.
 * `after` — що робити в кінці репліки: грати далі, стати на паузу чи повторити її.
 */
export function usePlayback(
  media: MediaController | null,
  cues: readonly Cue[],
  offsetMs: number,
  after: AfterCue,
): Playback {
  const [playing, setPlaying] = useState(false);
  const [cueIndex, setCueIndex] = useState(-1);
  const [lastCueIndex, setLastCueIndex] = useState(-1);
  const [second, setSecond] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState(false);
  const [unlinked, setUnlinked] = useState(false);
  // Репліка, після якої вже спрацювала автопауза (щоб не зупинятись двічі).
  const pausedAfter = useRef(-1);
  const settings = useRef({ cues, offsetMs, after });
  settings.current = { cues, offsetMs, after };

  const sync = useCallback(() => {
    if (!media) return;
    const { cues, offsetMs, after } = settings.current;
    const ms = media.currentTime * 1000;
    const before = cueBefore(cues, ms, offsetMs);
    const cue = before >= 0 ? cues[before] : undefined;
    if (after !== "continue" && !media.paused && cue && pausedAfter.current !== before) {
      // кінець репліки — з невеликим запасом на крок кадру
      if (ms >= cue.end + offsetMs - 40) {
        if (after === "loop") {
          media.seek(cueStartTime(cue, offsetMs) / 1000);
          return;
        }
        pausedAfter.current = before;
        media.pause();
      }
    }
    setCueIndex(cueAt(cues, ms, offsetMs));
    setLastCueIndex(before);
    setSecond(Math.floor(media.currentTime));
  }, [media]);

  useEffect(() => {
    if (!media) return;
    setError(false);
    setUnlinked(false);
    let frame = 0;
    const loop = () => {
      sync();
      frame = requestAnimationFrame(loop);
    };
    const offs = [
      media.on("play", () => {
        setPlaying(true);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(loop);
      }),
      media.on("pause", () => {
        setPlaying(false);
        cancelAnimationFrame(frame);
        sync();
      }),
      media.on("seeked", sync),
      media.on("meta", () => {
        setDuration(media.duration * 1000);
        setError(false);
        sync(); // стартова позиція (YouTube `t=`) видна ще до відтворення
      }),
      media.on("error", () => setError(true)),
      media.on("unlinked", () => setUnlinked(true)),
    ];
    return () => {
      cancelAnimationFrame(frame);
      for (const off of offs) off();
    };
  }, [media, sync]);

  // Нові субтитри чи зміщення — перерахувати репліку одразу, навіть на паузі.
  // biome-ignore lint/correctness/useExhaustiveDependencies: тригер — зміна треку чи зміщення
  useEffect(() => sync(), [cues, offsetMs, sync]);

  const play = useCallback(() => media?.play(), [media]);
  const pause = useCallback(() => media?.pause(), [media]);
  const toggle = useCallback(() => {
    if (!media) return;
    if (media.paused) media.play();
    else media.pause();
  }, [media]);

  const seek = useCallback(
    (ms: number) => {
      if (!media) return;
      pausedAfter.current = -1;
      media.seek(Math.max(0, ms) / 1000);
      sync();
    },
    [media, sync],
  );

  const playCue = useCallback(
    (index: number) => {
      const { cues, offsetMs } = settings.current;
      const cue = cues[index];
      if (!cue) return;
      seek(cueStartTime(cue, offsetMs));
      play();
    },
    [seek, play],
  );

  const repeat = useCallback(() => {
    if (!media) return;
    const { cues, offsetMs } = settings.current;
    playCue(Math.max(0, cueBefore(cues, media.currentTime * 1000, offsetMs)));
  }, [media, playCue]);

  const step = useCallback(
    (delta: 1 | -1) => {
      if (!media) return;
      const { cues, offsetMs } = settings.current;
      const current = cueBefore(cues, media.currentTime * 1000, offsetMs);
      playCue(Math.min(cues.length - 1, Math.max(0, current + delta)));
    },
    [media, playCue],
  );

  return {
    playing,
    cueIndex,
    lastCueIndex,
    second,
    duration,
    error,
    unlinked,
    toggle,
    pause,
    play,
    seek,
    repeat,
    step,
  };
}
