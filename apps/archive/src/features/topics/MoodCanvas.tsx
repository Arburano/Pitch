import type { Board } from "@study/vault";
import { boardBottom } from "@study/vault";
import {
  forwardRef,
  type KeyboardEvent,
  type PointerEvent,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useI18n } from "../../i18n";
import {
  canvasSize,
  type MoodTile,
  membersOf,
  moveGroup,
  moveTile,
  normalize,
  resizeGroup,
  tileName,
} from "../../shared/moodboard";
import { TileFace } from "./MoodTileFace";

const TAP_SLOP = 8;
const KEY_STEP = 20;

type Drag = {
  kind: "tile" | "group" | "resize";
  id: string;
  x: number;
  y: number;
  moved: boolean;
  base: Board;
  members: string[];
} | null;

export interface CanvasHandle {
  /** Центр видимої області в координатах полотна. */
  center(): { x: number; y: number };
}

/** Полотно: зони й плитки, перетягування pointer-подіями (поріг 8 px), масштаб кнопками. */
export const MoodCanvas = forwardRef<
  CanvasHandle,
  {
    board: Board;
    scale: number;
    tiles: ReadonlyMap<string, MoodTile>;
    srcFor(tile: MoodTile): string | null;
    selected: string | null;
    onChange(board: Board): void;
    onTile(key: string): void;
    onZone(id: string): void;
  }
>(function MoodCanvas({ board, scale, tiles, srcFor, selected, onChange, onTile, onZone }, ref) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<Board | null>(null);
  const drag = useRef<Drag>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const shown = draft ?? board;
  const size = canvasSize(shown, boardBottom(shown));

  useImperativeHandle(ref, () => ({
    center() {
      const el = scroller.current;
      if (!el) return { x: 0, y: 0 };
      return {
        x: (el.scrollLeft + el.clientWidth / 2) / scale,
        y: (el.scrollTop + el.clientHeight / 2) / scale,
      };
    },
  }));

  const commit = (next: Board) => {
    const n = normalize(next);
    if (n) {
      onChange(n.board);
      const el = scroller.current;
      if (el) {
        el.scrollLeft += n.dx * scale;
        el.scrollTop += n.dy * scale;
      }
    } else onChange(next);
  };

  const start =
    (kind: "tile" | "group" | "resize", id: string) => (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = {
        kind,
        id,
        x: e.clientX,
        y: e.clientY,
        moved: false,
        base: board,
        members: kind === "group" ? membersOf(board, id) : [],
      };
    };
  const apply = (d: NonNullable<Drag>, dx: number, dy: number): Board =>
    d.kind === "tile"
      ? moveTile(d.base, d.id, dx, dy)
      : d.kind === "group"
        ? moveGroup(d.base, d.id, dx, dy, d.members)
        : resizeGroup(d.base, d.id, dx, dy);
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const sx = e.clientX - d.x;
    const sy = e.clientY - d.y;
    if (!d.moved && Math.hypot(sx, sy) < TAP_SLOP) return;
    d.moved = true;
    setDraft(apply(d, sx / scale, sy / scale));
  };
  const end = (tap: () => void) => (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) {
      tap();
      return;
    }
    const next = apply(d, (e.clientX - d.x) / scale, (e.clientY - d.y) / scale);
    setDraft(null);
    commit(next);
  };
  const cancel = () => {
    drag.current = null;
    setDraft(null);
  };

  /** Shift + стрілки — переміщення з клавіатури (крім кнопок у шторці). */
  const keyMove = (apply1: (dx: number, dy: number) => Board) => (e: KeyboardEvent) => {
    if (!e.shiftKey) return;
    const d: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, -KEY_STEP],
      ArrowDown: [0, KEY_STEP],
    };
    const v = d[e.key];
    if (!v) return;
    e.preventDefault();
    commit(apply1(v[0], v[1]));
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <section
        ref={scroller}
        aria-label={t("mood.canvas")}
        className="min-h-[24rem] flex-1 overflow-auto border-y border-outline-variant bg-surface-lowest"
      >
        <div style={{ width: size.w * scale, height: size.h * scale }}>
          <div
            className="relative origin-top-left"
            style={{ width: size.w, height: size.h, transform: `scale(${scale})` }}
          >
            {shown.groups.map((g) => (
              <div
                key={g.id}
                className="pointer-events-none absolute rounded-lg border-2 border-dashed border-outline-variant"
                style={{ left: g.x, top: g.y, width: g.w, height: g.h }}
              >
                <button
                  type="button"
                  aria-label={t("mood.zone.open", { name: g.name || t("mood.group") })}
                  className="t-title-lg pointer-events-auto absolute top-0 left-0 max-w-full touch-none truncate rounded-br-lg bg-surface-high px-6 py-3 text-on-surface"
                  onPointerDown={start("group", g.id)}
                  onPointerMove={move}
                  onPointerUp={end(() => onZone(g.id))}
                  onPointerCancel={cancel}
                  onKeyDown={keyMove((dx, dy) => moveGroup(board, g.id, dx, dy))}
                >
                  {g.name || t("mood.group")}
                </button>
                <span
                  aria-hidden
                  className="pointer-events-auto absolute right-0 bottom-0 size-20 touch-none cursor-nwse-resize rounded-tl-lg bg-surface-high"
                  onPointerDown={start("resize", g.id)}
                  onPointerMove={move}
                  onPointerUp={end(() => {})}
                  onPointerCancel={cancel}
                />
              </div>
            ))}
            {Object.entries(shown.tiles).map(([key, pos]) => {
              const tile = tiles.get(key);
              if (!tile) return null; // orphan: позиція лишається у файлі, плитки не видно
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={`${tile.isVideo ? t("mood.video") : t("mood.photo")}: ${tileName(tile)}`}
                  className={`absolute touch-none overflow-hidden rounded-lg bg-surface-high ${
                    selected === key ? "ring-4 ring-primary" : ""
                  }`}
                  style={{ left: pos.x, top: pos.y, width: pos.w, height: pos.w }}
                  onPointerDown={start("tile", key)}
                  onPointerMove={move}
                  onPointerUp={end(() => onTile(key))}
                  onPointerCancel={cancel}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onTile(key);
                    } else keyMove((dx, dy) => moveTile(board, key, dx, dy))(e);
                  }}
                >
                  <TileFace tile={tile} src={srcFor(tile)} showName={pos.w * scale >= 120} />
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
});
