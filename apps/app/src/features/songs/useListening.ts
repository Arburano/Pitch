import { useEffect, useRef } from "react";
import { logMinutes } from "../../shared/cards/cards";

const CHUNK_MS = 60_000;

/** Час, поки грає пісня, іде у хвилини дня: раз на хвилину і при виході. */
export function useListening(playing: boolean, songId: string): void {
  const heard = useRef(0);
  useEffect(() => {
    if (!playing) return;
    let since = Date.now();
    const take = () => {
      heard.current += Date.now() - since;
      since = Date.now();
    };
    const timer = setInterval(() => {
      take();
      if (heard.current < CHUNK_MS) return;
      void logMinutes("song", heard.current, songId).catch(() => undefined);
      heard.current = 0;
    }, 10_000);
    return () => {
      take();
      clearInterval(timer);
    };
  }, [playing, songId]);
  useEffect(
    () => () => {
      void logMinutes("song", heard.current, songId).catch(() => undefined);
      heard.current = 0;
    },
    [songId],
  );
}
