import { cn, Icon } from "@study/ui";
import { type PointerEvent, type ReactNode, useRef, useState } from "react";

export interface SwipeAction {
  icon: string;
  label: string;
  onClick(): void;
  danger?: boolean;
}

/** Ширина однієї дії під рядком, px (≥ 44 — зона дотику). */
const ACTION_W = 76;
/** Скільки пікселів руху вирішують, що це свайп, а не тап чи прокрутка. */
const SLOP = 8;

/**
 * Рядок, що зсувається вліво й відкриває дії. Лише дотик/перо: мишею й клавіатурою ті самі дії —
 * у деталях рядка (шторка або панель). Вертикальна прокрутка лишається браузеру (pan-y).
 */
export function SwipeRow({
  open,
  onOpenChange,
  actions,
  children,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  actions: readonly SwipeAction[];
  children: ReactNode;
}) {
  const width = actions.length * ACTION_W;
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const swallow = useRef(false);
  const [shift, setShift] = useState<number | null>(null);
  const offset = shift ?? (open ? -width : 0);

  const down = (e: PointerEvent) => {
    swallow.current = false;
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (!d.moved) {
      if (Math.abs(dx) < SLOP || Math.abs(dx) < Math.abs(e.clientY - d.y)) return;
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setShift(Math.min(0, Math.max(-width, (open ? -width : 0) + dx)));
  };
  const end = (e: PointerEvent, cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    // Клік після свайпу не має відкривати рядок.
    swallow.current = !cancelled;
    const dx = e.clientX - d.x;
    if (!cancelled) onOpenChange(open ? dx < width / 3 : dx < -width / 3);
    setShift(null);
  };

  return (
    <div className="relative -mx-2 overflow-hidden rounded-md">
      {(open || shift !== null) && (
        <div className="absolute inset-y-0 right-0 flex">
          {actions.map((a) => (
            <button
              key={a.icon}
              type="button"
              onClick={a.onClick}
              style={{ width: ACTION_W }}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 bg-surface-high t-body-md",
                a.danger ? "text-danger" : "text-on-surface",
              )}
            >
              <Icon name={a.icon} size={20} />
              {a.label}
            </button>
          ))}
        </div>
      )}
      <div
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => end(e, false)}
        onPointerCancel={(e) => end(e, true)}
        onClickCapture={(e) => {
          if (!swallow.current && !open) return;
          // Тап по відсунутому рядку лише повертає його на місце.
          if (!swallow.current) onOpenChange(false);
          swallow.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        className={cn("relative touch-pan-y bg-bg", shift === null && "transition-state")}
      >
        {children}
      </div>
    </div>
  );
}
