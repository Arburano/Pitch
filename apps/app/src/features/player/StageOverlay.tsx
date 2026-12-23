import { cn } from "@study/ui";
import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef } from "react";
import { useT } from "../../shared/i18n";
import { useAutoHide } from "../../shared/media/useAutoHide";
import { type SubtitlePosition, useSettings } from "../../shared/settings/store";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Шар поверх відео на весь екран: верхня панель і контроли (зникають через 3 с), репліка.
 * Перехоплювач над відео: клік — пауза/відтворення, рух — показати контроли (над iframe YouTube
 * події миші інакше до нас не доходять). Картка слова — поруч зі сценою, а не поверх неї.
 *
 * `variant`: `desktop` — субтитри можна перетягнути (позиція запам'ятовується);
 * `phone` — телефон горизонтально, субтитри внизу по центру.
 */
export function StageOverlay({
  variant,
  leading,
  title,
  actions,
  subtitle,
  controls,
  playing,
  pinned,
  onSurfaceClick,
}: {
  variant: "desktop" | "phone";
  leading: ReactNode;
  title: string;
  actions: ReactNode;
  subtitle: ReactNode;
  controls: ReactNode;
  playing: boolean;
  /** Не ховати контроли (відкрита картка слова). */
  pinned: boolean;
  onSurfaceClick: () => void;
}) {
  const { visible, reveal } = useAutoHide(playing && !pinned);
  const wasHidden = useRef(false);
  const hidden = !visible && "pointer-events-none opacity-0";

  return (
    <div
      className="absolute inset-0 flex flex-col justify-between"
      onPointerMove={reveal}
      onPointerDown={reveal}
    >
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: клавіатурний еквівалент — пробіл */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: поверхня відео, як у будь-якому плеєрі */}
      <div
        className="absolute inset-0"
        onPointerDown={() => {
          wasHidden.current = !visible;
        }}
        onClick={() => {
          // на телефоні перший дотик по прихованих контролах лише показує їх
          if (variant === "phone" && wasHidden.current) return;
          onSurfaceClick();
        }}
      />
      <div
        className={cn(
          "relative flex items-center gap-3 bg-linear-to-b from-bg/85 to-transparent px-[calc(var(--s-4)+var(--safe-left))] pt-[calc(var(--s-2)+var(--safe-top))] pb-6 transition-opacity",
          hidden,
        )}
      >
        {leading}
        <span className="min-w-0 flex-1 truncate t-title-md">{title}</span>
        {actions}
      </div>

      {variant === "desktop" && subtitle && (
        <DraggableSubtitle raised={visible}>{subtitle}</DraggableSubtitle>
      )}

      <div className="pointer-events-none relative flex flex-col gap-2 bg-linear-to-t from-bg via-bg/80 to-transparent px-[calc(var(--s-6)+var(--safe-left))] pt-8 pb-[calc(var(--s-3)+var(--safe-bottom))]">
        {variant === "phone" && subtitle && (
          <div className="pointer-events-auto self-center">{subtitle}</div>
        )}
        <div className={cn("pointer-events-auto flex flex-col gap-1 transition-opacity", hidden)}>
          {controls}
        </div>
      </div>
    </div>
  );
}

/**
 * Субтитри, які можна перетягнути за ручку в будь-яке місце екрана (і стрілками з клавіатури,
 * коли ручка у фокусі). Позиція — у налаштуваннях, у % від сцени.
 */
function DraggableSubtitle({
  raised,
  children,
}: {
  /** Контроли видно — репліка стає над ними. */
  raised: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const pos = useSettings((s) => s.subtitlePosition);
  const setPos = useSettings((s) => s.setSubtitlePosition);
  const drag = useRef<{ dx: number; dy: number; rect: DOMRect } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const place = (p: SubtitlePosition) => setPos({ x: clamp(p.x, 5, 95), y: clamp(p.y, 12, 98) });

  function onDown(e: PointerEvent<HTMLButtonElement>) {
    const stage = box.current?.offsetParent?.getBoundingClientRect();
    if (!stage) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const anchorX = stage.left + (pos.x / 100) * stage.width;
    const anchorY = stage.top + (pos.y / 100) * stage.height;
    drag.current = { dx: e.clientX - anchorX, dy: e.clientY - anchorY, rect: stage };
  }
  function onMove(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d) return;
    place({
      x: ((e.clientX - d.dx - d.rect.left) / d.rect.width) * 100,
      y: ((e.clientY - d.dy - d.rect.top) / d.rect.height) * 100,
    });
  }
  function onKey(e: KeyboardEvent<HTMLButtonElement>) {
    const step = e.shiftKey ? 10 : 2;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    e.stopPropagation(); // не перемикати репліки, поки рухаємо субтитри
    place({ x: pos.x + m[0], y: pos.y + m[1] });
  }

  return (
    <div
      ref={box}
      className="absolute flex max-w-[80%] -translate-x-1/2 -translate-y-full items-start gap-2 rounded-lg bg-bg/80 py-3 pr-6 pl-2"
      style={{ left: `${pos.x}%`, top: raised ? `min(${pos.y}%, 100% - 184px)` : `${pos.y}%` }}
    >
      <button
        type="button"
        aria-label={t("player.moveSubtitles")}
        title={t("player.moveSubtitles")}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={() => {
          drag.current = null;
        }}
        onKeyDown={onKey}
        className="flex h-11 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-on-surface-variant hover:bg-surface-high active:cursor-grabbing"
      >
        <span className="material-symbols-outlined" aria-hidden="true">
          drag_indicator
        </span>
      </button>
      <div className="min-w-0 text-center">{children}</div>
    </div>
  );
}
