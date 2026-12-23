import { useEffect, useRef } from "react";
import { logMinutes } from "../cards/cards";

const TICK_MS = 10_000;
const CHUNK_MS = 60_000;

/**
 * Час заняття йде у хвилини дня: раз на хвилину і при виході. `present` — чи людина ще тут
 * (для читання: книга може лежати відкритою годинами).
 */
export function useTimeLog(
  kind: string,
  refId: string,
  running: boolean,
  present?: () => boolean,
): void {
  const total = useRef(0);
  const here = useRef(present);
  here.current = present;
  useEffect(() => {
    if (!running) return;
    let since = Date.now();
    const take = () => {
      if (here.current?.() ?? true) total.current += Date.now() - since;
      since = Date.now();
    };
    const timer = setInterval(() => {
      take();
      if (total.current < CHUNK_MS) return;
      void logMinutes(kind, total.current, refId).catch(() => undefined);
      total.current = 0;
    }, TICK_MS);
    return () => {
      take();
      clearInterval(timer);
    };
  }, [running, kind, refId]);
  useEffect(
    () => () => {
      void logMinutes(kind, total.current, refId).catch(() => undefined);
      total.current = 0;
    },
    [kind, refId],
  );
}
