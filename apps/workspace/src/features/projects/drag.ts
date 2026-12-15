import type { PointerEvent as ReactPointerEvent } from "react";

export interface DragHandlers {
  /** Перетягування почалося (рух більший за поріг). */
  onStart(): void;
  onMove(x: number, y: number): void;
  onDrop(x: number, y: number): void;
  onCancel(): void;
}

/**
 * Перетягування на рідних pointer events (без залежностей): лише миша й перо — на дотик
 * натомість кнопки (меню «Перемістити в…», ↑↓), щоб не конфліктувати з прокруткою.
 * Поріг 6 px відрізняє клік від перетягування; Esc скасовує. Повертає true, якщо стежимо.
 */
export function startPointerDrag(e: ReactPointerEvent, h: DragHandlers, threshold = 6): boolean {
  if (e.button !== 0 || e.pointerType === "touch") return false;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let active = false;
  const move = (ev: PointerEvent) => {
    if (!active) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < threshold) return;
      active = true;
      h.onStart();
    }
    ev.preventDefault();
    h.onMove(ev.clientX, ev.clientY);
  };
  const stop = () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", cancel);
    removeEventListener("keydown", key, true);
  };
  const up = (ev: PointerEvent) => {
    stop();
    if (active) {
      // Клік, що йде за відпусканням, не має відкривати задачу.
      addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", swallow, true), 0);
      h.onDrop(ev.clientX, ev.clientY);
    }
  };
  const cancel = () => {
    stop();
    if (active) h.onCancel();
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    cancel();
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", cancel);
  addEventListener("keydown", key, true);
  return true;
}

function swallow(e: Event) {
  e.stopPropagation();
  e.preventDefault();
}

/** Індекс вставки серед рядків `[data-id]` контейнера (без перетягуваного) за координатою Y. */
export function dropIndex(container: HTMLElement | null, dragged: string, y: number): number {
  if (!container) return 0;
  const rows = [...container.querySelectorAll<HTMLElement>("[data-id]")].filter(
    (r) => r.dataset.id !== dragged,
  );
  const i = rows.findIndex((r) => {
    const b = r.getBoundingClientRect();
    return y < b.top + b.height / 2;
  });
  return i < 0 ? rows.length : i;
}
