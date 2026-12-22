import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { BodyGroup } from "./parts";
import type { Colors, Points, Shot } from "./shot";
import type { Studio } from "./studio";

export type { ClipId } from "./clips";
export type { Colors, Level, Levels, Points, Shot } from "./shot";

const MODEL_URL = new URL("../assets/body.glb", import.meta.url).href;

/** Кольори — лише з токенів додатка (`--c-heat-0..4`, `--c-body-*`). */
function readColors(): Colors {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string) => css.getPropertyValue(n).trim() || "#888888";
  return {
    heat: [v("--c-heat-0"), v("--c-heat-1"), v("--c-heat-2"), v("--c-heat-3"), v("--c-heat-4")],
    bone: v("--c-body-bone"),
    tendon: v("--c-body-tendon"),
    prop: v("--c-body-prop"),
  };
}

let opening: Promise<Studio> | null = null;
/** Спільна студія; після збою наступний виклик пробує знову. */
function studio(): Promise<Studio> {
  opening ??= import("./studio")
    .then((m) => m.Studio.open(MODEL_URL, readColors()))
    .catch((e: unknown) => {
      opening = null;
      throw e;
    });
  return opening;
}

// ── Черга нерухомих кадрів: по одному за раз, щоб список не блокував дотик ──

interface Job {
  live: () => boolean;
  run: (s: Studio) => void;
  fail: (e: unknown) => void;
}
const queue: Job[] = [];
let busy = false;
async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const job = queue.shift() as Job;
    if (!job.live()) continue;
    try {
      job.run(await studio());
    } catch (e) {
      job.fail(e);
    }
    await new Promise((r) => setTimeout(r, 0));
  }
  busy = false;
}

/** Готові кадри: старі витісняються, щойно разом займають понад 12 млн пікселів (~48 МБ). */
const CACHE_PX = 12_000_000;
const cache = new Map<string, { image: HTMLCanvasElement; points: Points }>();
function remember(key: string, entry: { image: HTMLCanvasElement; points: Points }) {
  cache.set(key, entry);
  let sum = 0;
  for (const c of cache.values()) sum += c.image.width * c.image.height;
  for (const [k, c] of cache) {
    if (sum <= CACHE_PX || k === key) break;
    sum -= c.image.width * c.image.height;
    cache.delete(k);
  }
}

const density = () => Math.min(2, globalThis.devicePixelRatio || 1);

/** Полотно заповнює коробку; розмір і місце задає `className` зовні (хоч би й `absolute`). */
const BOX = { position: "relative", width: "100%", height: "100%" } as const;

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w && h) setSize((s) => (s?.w === w && s.h === h ? s : { w, h }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export type BodyStatus = "loading" | "ready" | "error";

interface CommonProps {
  shot: Shot;
  /** Підпис для скрінрідера; без нього — декорація. */
  label?: string;
  className?: string;
  /** Точки кадру (виноски, лінія хребта) після малювання. */
  onPoints?: (p: Points) => void;
  onStatus?: (s: BodyStatus) => void;
}

/** Нерухома фігура: малюється один раз і лишається картинкою. */
export function BodyFigure({
  shot,
  label,
  className,
  onPoints,
  onStatus,
  onPick,
}: CommonProps & { onPick?: (g: BodyGroup) => void }) {
  const [ref, size] = useSize();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [seen, setSeen] = useState(false);
  const cb = useRef({ onPoints, onStatus });
  cb.current = { onPoints, onStatus };
  const id = JSON.stringify(shot);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) setSeen(true);
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);

  useEffect(() => {
    if (!size || !seen) return;
    const target = canvas.current;
    if (!target) return;
    let live = true;
    const key = `${id}|${size.w}x${size.h}@${density()}`;
    const show = (e: { image: HTMLCanvasElement; points: Points }) => {
      target.width = e.image.width;
      target.height = e.image.height;
      target.getContext("2d")?.drawImage(e.image, 0, 0);
      cb.current.onPoints?.(e.points);
      cb.current.onStatus?.("ready");
    };
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      show(hit);
      return;
    }
    cb.current.onStatus?.("loading");
    queue.push({
      live: () => live,
      run: (s) => {
        const image = document.createElement("canvas");
        const points = s.draw(image, JSON.parse(id) as Shot, size.w, size.h, density());
        const entry = { image, points };
        remember(key, entry);
        if (live) show(entry);
      },
      fail: (e) => {
        console.warn("body3d: figure failed", e);
        if (live) cb.current.onStatus?.("error");
      },
    });
    void pump();
    return () => {
      live = false;
    };
  }, [id, size, seen]);

  return (
    <div className={className}>
      <div ref={ref} style={BOX}>
        <canvas
          ref={canvas}
          role={label ? "img" : undefined}
          aria-label={label}
          aria-hidden={label ? undefined : true}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
          onClick={
            onPick && size
              ? (e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const x = e.clientX - r.left;
                  const y = e.clientY - r.top;
                  studio().then(
                    (s) => {
                      const g = s.pick(shot, size.w, size.h, x, y);
                      if (g) onPick(g);
                    },
                    (err: unknown) => console.warn("body3d: pick failed", err),
                  );
                }
              : undefined
          }
        />
      </div>
    </div>
  );
}

/** Ракурс, повернутий пальцем (додається до кута кліпу). */
export interface Turn {
  az: number;
  el: number;
}

/**
 * Жива фігура: рух за кліпом, поворот пальцем убік. Кадри малюються лише поки фігуру видно
 * і щось змінюється; сама спиняється, коли вкладку сховано.
 */
export function BodyLive({
  shot,
  label,
  className,
  playing = false,
  turn,
  onTurn,
  onPoints,
  onStatus,
}: CommonProps & { playing?: boolean; turn: Turn; onTurn: (t: Turn) => void }) {
  const [ref, size] = useSize();
  const canvas = useRef<HTMLCanvasElement>(null);
  const cb = useRef({ onPoints, onStatus });
  cb.current = { onPoints, onStatus };
  const clock = useRef(shot.t ?? 0);
  const id = JSON.stringify(shot);
  const first = useRef(true);
  // Інший рух починається з початку; пауза лишає позу на місці.
  const clip = shot.clip;
  // biome-ignore lint/correctness/useExhaustiveDependencies: лише зміна кліпу
  useEffect(() => {
    if (first.current) first.current = false;
    else clock.current = shot.t ?? 0;
  }, [clip]);

  useEffect(() => {
    const target = canvas.current;
    if (!size || !target) return;
    const s0 = JSON.parse(id) as Shot;
    let base = { az: s0.az ?? 20, el: s0.el ?? 6 };
    let seconds = 0;
    let live = true;
    let visible = true;
    let frame = 0;
    let last = 0;
    let st: Studio | null = null;
    const draw = () => {
      if (!st) return;
      const points = st.draw(
        target,
        { ...s0, t: clock.current, az: base.az + turn.az, el: base.el + turn.el },
        size.w,
        size.h,
        density(),
      );
      cb.current.onPoints?.(points);
    };
    const tick = (now: number) => {
      if (!live) return;
      if (visible && !document.hidden) {
        clock.current = (clock.current + Math.min(100, last ? now - last : 0) / 1000 / seconds) % 1;
        draw();
      }
      last = now;
      frame = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver((es) => {
      visible = es.at(-1)?.isIntersecting ?? true;
    });
    io.observe(target);
    if (!opening) cb.current.onStatus?.("loading");
    studio().then(
      (s) => {
        if (!live) return;
        st = s;
        const c = s.clip(s0);
        base = { az: s0.az ?? c.view, el: s0.el ?? 6 };
        seconds = c.seconds;
        draw();
        cb.current.onStatus?.("ready");
        if (playing && seconds) frame = requestAnimationFrame(tick);
      },
      (e: unknown) => {
        console.warn("body3d: view failed", e);
        if (live) cb.current.onStatus?.("error");
      },
    );
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      io.disconnect();
    };
  }, [id, size, playing, turn]);

  const drag = useRef<{ x: number; y: number; from: Turn } | null>(null);
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    onTurn({
      az: d.from.az - (e.clientX - d.x) * 0.55,
      el: Math.max(-20, Math.min(60, d.from.el + (e.clientY - d.y) * 0.25)),
    });
  };
  return (
    <div className={className}>
      <div
        ref={ref}
        // pan-y: вертикальний свайп і далі гортає сторінку.
        style={{ ...BOX, touchAction: "pan-y", cursor: "grab" }}
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button, a")) return;
          drag.current = { x: e.clientX, y: e.clientY, from: turn };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <canvas
          ref={canvas}
          role={label ? "img" : undefined}
          aria-label={label}
          aria-hidden={label ? undefined : true}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
        />
      </div>
    </div>
  );
}
