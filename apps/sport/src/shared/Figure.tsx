// Фігура в екранах Sport: пара спереду/ззаду з виносками, жива сцена вправи, мініатюри.

import {
  BodyFigure,
  BodyLive,
  type BodyStatus,
  type Levels,
  type Points,
  type Shot,
  type Turn,
} from "@study/body3d/view";
import type { MuscleGroup } from "@study/sport-module";
import { Button, cn, Icon } from "@study/ui";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { type MessageKey, useI18n } from "../i18n";
import { useWidth } from "./charts";
import { type ExerciseLike, exerciseShot } from "./clip";
import { useOwnPosture } from "./posture";
import { RoundButton, Segments } from "./studio";
import { useStoredChoice } from "./ui";

/** Стан сцени: завантаження моделі або збій 3D (решта екрана працює). */
function StageStatus({ status, onRetry }: { status: BodyStatus; onRetry: () => void }) {
  const { t } = useI18n();
  if (status === "ready") return null;
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-on-surface-variant"
      aria-busy={status === "loading" || undefined}
    >
      {status === "loading" ? (
        <Icon name="accessibility_new" className="animate-pulse" />
      ) : (
        <>
          <p className="t-body-md max-w-60 text-center">{t("body3d.error")}</p>
          <Button variant="secondary" icon="refresh" onClick={onRetry}>
            {t("common.retry")}
          </Button>
        </>
      )}
    </div>
  );
}

function useStatus() {
  const [status, setStatus] = useState<BodyStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  return {
    status,
    setStatus,
    attempt,
    retry: () => {
      setStatus("loading");
      setAttempt((a) => a + 1);
    },
  };
}

export interface Callout {
  muscle: MuscleGroup;
  value: string;
}

/** Групи, до яких лінія йде від фігури спереду; решта — ззаду. */
const FRONT = new Set<MuscleGroup>([
  "chest",
  "biceps",
  "abs",
  "obliques",
  "quads",
  "adductors",
  "forearms",
]);
const PER_SIDE = 3;
const GAP = 60;

const standing = (levels: Levels, az: number): Shot => ({
  levels,
  az,
  h: 1.88,
  at: [0, 0.83, 0],
  floor: false,
});

/** Дві фігури з підсвіченими м'язами й числами-виносками; тап по м'язу чи виносці — деталі. */
export function FigurePair({
  levels,
  callouts = [],
  label,
  onSelect,
}: {
  levels: Levels;
  callouts?: readonly Callout[];
  label: string;
  onSelect?: (m: MuscleGroup) => void;
}) {
  const { t } = useI18n();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [height, setHeight] = useState(0);
  const [front, setFront] = useState<Points | null>(null);
  const [back, setBack] = useState<Points | null>(null);
  const { status, setStatus, attempt, retry } = useStatus();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    setHeight(el.clientHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);

  // Фігури трохи перекриваються полями: разом 0,86 висоти, по боках — місце для виносок.
  const h = Math.min(height, width * 1.02);
  const fw = h * 0.5;
  const shift = h * 0.36;
  const left = (width - fw - shift) / 2;
  const top = height - h;
  const sides = [
    { points: front, x: left, items: callouts.filter((c) => FRONT.has(c.muscle)) },
    { points: back, x: left + shift, items: callouts.filter((c) => !FRONT.has(c.muscle)) },
  ].map((s, side) => {
    const rows = s.items
      .slice(0, PER_SIDE)
      .map((c) => {
        const p = s.points?.[`${c.muscle}-r`];
        return p ? { ...c, x: p[0] + s.x, y: p[1] + top } : null;
      })
      .filter((r) => r !== null)
      .sort((a, b) => a.y - b.y);
    // Підписи не налазять: розсуваємо вниз, а якщо не вміщаються — весь стовпчик угору.
    let prev = -GAP;
    const placed = rows.map((r) => {
      prev = Math.max(prev + GAP, r.y - 24);
      return { ...r, ly: prev };
    });
    const over = Math.max(0, prev + GAP - height);
    return { side, rows: placed.map((r) => ({ ...r, ly: Math.max(0, r.ly - over) })) };
  });
  const edge = Math.max(0, left - 96);

  return (
    <div ref={ref} className="absolute inset-0 mx-4">
      {width > 0 && h > 0 && (
        <>
          {[20, 200].map((az, i) => (
            <div
              key={`${az}-${attempt}`}
              className="absolute"
              style={{ width: fw, height: h, left: left + i * shift, top }}
            >
              <BodyFigure
                className="size-full"
                shot={standing(levels, az)}
                label={i === 0 ? label : undefined}
                onPoints={i === 0 ? setFront : setBack}
                onStatus={setStatus}
                onPick={onSelect}
              />
            </div>
          ))}
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
            {sides.flatMap(({ side, rows }) =>
              rows.map((r) => {
                const name = t(`muscle.${r.muscle}` as MessageKey);
                const w = Math.min(84, Math.max(20, name.length * 7.6));
                const x = side === 0 ? edge + w + 6 : width - edge - w - 6;
                return (
                  <g key={r.muscle} className="stroke-on-surface" opacity={0.8}>
                    <line x1={x} y1={r.ly + 36} x2={r.x} y2={r.y} strokeWidth={1} />
                    <circle cx={r.x} cy={r.y} r={3} className="fill-on-surface" stroke="none" />
                  </g>
                );
              }),
            )}
          </svg>
          {sides.flatMap(({ side, rows }) =>
            rows.map((r) => {
              const text = (
                <>
                  <span className="t-sp-num block">{r.value}</span>
                  <span className="t-body-md block leading-4">
                    {t(`muscle.${r.muscle}` as MessageKey)}
                  </span>
                </>
              );
              const cls = cn("absolute max-w-22", side === 1 && "text-right");
              const style = { top: r.ly, [side === 0 ? "left" : "right"]: edge };
              return onSelect ? (
                <button
                  key={r.muscle}
                  type="button"
                  className={cn(cls, side === 0 && "text-left", "min-h-11 min-w-11")}
                  style={style}
                  onClick={() => onSelect(r.muscle)}
                >
                  {text}
                </button>
              ) : (
                <div key={r.muscle} className={cls} style={style}>
                  {text}
                </div>
              );
            }),
          )}
        </>
      )}
      <StageStatus status={status} onRetry={retry} />
    </div>
  );
}

const STILL: Turn = { az: 0, el: 0 };
export type Layer = "muscles" | "skeleton";

const calm = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Кадр зблизька обрізає тіло: край розчиняється в тлі, а не рветься. */
const fadeOf = (s: Shot) =>
  s.joint
    ? "[mask-image:linear-gradient(transparent,black_26%,black_86%,transparent)]"
    : (s.h ?? 2) < 1.7
      ? "[mask-image:linear-gradient(black_84%,transparent)]"
      : null;

/** Жива сцена: рух, пауза, поворот, шар м'язів чи скелета. Кнопки ставить екран. */
export function useStage(
  shot: Shot | null,
  label: string,
  opts: {
    /** Лише цей шар, без перемикача. */
    only?: Layer;
    onPoints?: (p: Points) => void;
  } = {},
) {
  const own = useOwnPosture();
  const { t } = useI18n();
  const [playing, setPlaying] = useState(() => !calm());
  const [turn, setTurn] = useState<Turn>(STILL);
  const [chosen, setLayer] = useStoredChoice<Layer>(
    "sport.body.layer",
    ["muscles", "skeleton"],
    "muscles",
  );
  // Скелет показує й власні дуги хребта, якщо їх вписано в «Тілі».
  const layer = opts.only ?? chosen;
  const { status, setStatus, attempt, retry } = useStatus();
  const moves = Boolean(shot?.clip);
  const turned = turn.az !== 0 || turn.el !== 0;
  return {
    layer,
    view: (
      <>
        {shot && (
          <BodyLive
            key={attempt}
            className={cn("absolute inset-0", shot && fadeOf(shot))}
            shot={
              layer === "skeleton"
                ? { ...(own ? { posture: own } : {}), ...shot, skeleton: true }
                : shot
            }
            label={label}
            playing={playing && moves}
            turn={turn}
            onTurn={setTurn}
            onPoints={opts.onPoints}
            onStatus={setStatus}
          />
        )}
        <StageStatus status={shot ? status : "loading"} onRetry={retry} />
      </>
    ),
    play: moves ? (
      <RoundButton
        icon={playing ? "pause" : "play_arrow"}
        label={t(playing ? "body3d.pause" : "body3d.play")}
        onClick={() => setPlaying((p) => !p)}
      />
    ) : null,
    reset: (
      <RoundButton
        icon={turned ? "restart_alt" : "360"}
        label={t(turned ? "body3d.reset" : "body3d.turn")}
        onClick={() => setTurn(turned ? STILL : { az: 90, el: 0 })}
      />
    ),
    layers: (
      <Segments
        label={t("body3d.layer")}
        value={layer}
        onChange={setLayer}
        options={[
          { value: "muscles", label: t("body3d.muscles") },
          { value: "skeleton", label: t("body3d.skeleton") },
        ]}
      />
    ),
  };
}

/** Мініатюра вправи: мить руху з м'язами, що працюють. */
export function ExerciseThumb({
  exercise,
  className,
  t: moment,
}: {
  exercise: ExerciseLike;
  className?: string;
  t?: number;
}) {
  const shot = useMemo(() => {
    const s = exerciseShot(exercise);
    return { ...s, zoom: s.clip ? 0.86 : 1.04, ...(moment !== undefined ? { t: moment } : {}) };
  }, [exercise, moment]);
  return (
    <span className={cn("bg-tile block shrink-0 overflow-hidden rounded-tile", className)}>
      <BodyFigure className="size-full" shot={shot} />
    </span>
  );
}

/** Маленька пара фігур дня плану. */
export function DayFigures({ levels, className }: { levels: Levels; className?: string }) {
  return (
    <span className={cn("flex shrink-0 -space-x-3", className)}>
      {[22, 202].map((az) => (
        <BodyFigure key={az} className="h-full flex-1" shot={standing(levels, az)} />
      ))}
    </span>
  );
}

/** Кольорова крапка легенди з підписом. */
export function LegendDot({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", className)} />
      {children}
    </span>
  );
}
