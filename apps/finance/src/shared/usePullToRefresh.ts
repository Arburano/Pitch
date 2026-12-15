import { type RefObject, useEffect, useRef, useState } from "react";

/** Відступ індикатора (після опору 0,5 — це ~120 px руху пальця), з якого відпускання оновлює. */
export const PULL_THRESHOLD = 60;

/** Найближчий предок, що прокручується (або сама сторінка). */
function scrollTopOf(el: HTMLElement | null): number {
  let node: HTMLElement | null = el;
  while (node) {
    if (node.scrollTop > 0) return node.scrollTop;
    node = node.parentElement;
  }
  return globalThis.scrollY ?? 0;
}

/**
 * Pull-to-refresh для дотику: тягнемо вниз, коли список уже на самому верху. Видимий
 * кнопковий еквівалент («Оновити») обов'язковий — жест лише дублює його.
 */
export function usePullToRefresh<T extends HTMLElement>(
  onRefresh: () => void,
  enabled = true,
): { ref: RefObject<T | null>; pull: number; armed: boolean } {
  const ref = useRef<T>(null);
  const [pull, setPull] = useState(0);
  const cb = useRef(onRefresh);
  cb.current = onRefresh;
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let startY: number | null = null;
    let dist = 0;
    const start = (e: TouchEvent) => {
      startY =
        scrollTopOf(el) <= 0 && e.touches.length === 1 ? (e.touches[0]?.clientY ?? null) : null;
      dist = 0;
    };
    const move = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = (e.touches[0]?.clientY ?? startY) - startY;
      // Опір: що далі, то повільніше.
      dist = dy > 0 ? Math.min(120, dy * 0.5) : 0;
      setPull(dist);
    };
    const end = () => {
      if (startY !== null && dist >= PULL_THRESHOLD) cb.current();
      startY = null;
      dist = 0;
      setPull(0);
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [enabled]);
  return { ref, pull, armed: pull >= PULL_THRESHOLD };
}
