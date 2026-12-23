import {
  createRng,
  type Dot,
  moveDots,
  TRACK_LOADS,
  TRACK_MS,
  TRACK_RADIUS,
  trackDots,
  trackingScore,
} from "@study/core";
import { cn } from "@study/ui";
import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { BigButton } from "../../../shared/ui/Big";
import { GameStatus } from "../games/GameStatus";
import type { TestProps } from "./types";

const CUE_MS = 2200;

/** Стеження: кілька точок підсвітились, далі всі однакові й рухаються; знайти ті самі. */
export function TrackingTest({ onDone }: TestProps) {
  const t = useT();
  const rng = useMemo(() => createRng(), []);
  const [round, setRound] = useState(0);
  const [dots, setDots] = useState(() => trackDots(rng));
  const [phase, setPhase] = useState<"cue" | "move" | "pick">("cue");
  const [picked, setPicked] = useState<number[]>([]);
  const results = useRef<{ load: number; correct: number }[]>([]);
  const load = TRACK_LOADS[round] ?? 0;

  useEffect(() => {
    if (phase !== "cue") return;
    const id = setTimeout(() => setPhase("move"), CUE_MS);
    return () => clearTimeout(id);
  }, [phase]);

  useEffect(() => {
    if (phase !== "move") return;
    let frame = 0;
    let last = performance.now();
    const end = last + TRACK_MS;
    const tick = (now: number) => {
      const ms = now - last;
      last = now;
      setDots((d) => moveDots(d, ms));
      if (now >= end) setPhase("pick");
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  /** Точки могли зупинитися впритул: беремо найближчу до пальця, а не ту, чия зона зверху. */
  function nearest(e: MouseEvent<HTMLButtonElement>, i: number): number {
    const field = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!field || e.detail === 0) return i; // натиснуто з клавіатури
    const x = ((e.clientX - field.left) / field.width) * 100;
    const y = ((e.clientY - field.top) / field.height) * 100;
    const far = (d: Dot) => Math.hypot(d.x - x, d.y - y);
    return dots.reduce((best, d, k) => (far(d) < far(dots[best] as Dot) ? k : best), i);
  }
  function toggle(i: number) {
    if (phase !== "pick") return;
    setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length < load ? [...p, i] : p));
  }
  function confirm() {
    // Перші `load` точок — ті, що світилися: порядок точок і так випадковий.
    results.current.push({ load, correct: picked.filter((i) => i < load).length });
    if (round + 1 >= TRACK_LOADS.length) {
      onDone(trackingScore(results.current));
      return;
    }
    setPicked([]);
    setDots(trackDots(rng));
    setRound(round + 1);
    setPhase("cue");
  }

  return (
    <div className="mx-auto flex w-full max-w-[min(100%,58dvh)] flex-col gap-4 landscape:max-w-3xl landscape:flex-row landscape:items-center landscape:gap-6">
      <div className="relative aspect-square w-full rounded-lg bg-surface landscape:order-first landscape:w-[calc(100dvh-7rem)] landscape:shrink-0">
        {dots.map((d, i) => {
          const on = (phase === "cue" && i < load) || picked.includes(i);
          return (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: точка — це її номер
              key={i}
              type="button"
              data-target={i < load || undefined}
              aria-label={t("training.cell", { n: i + 1 })}
              aria-pressed={picked.includes(i)}
              disabled={phase !== "pick"}
              onClick={(e) => toggle(nearest(e, i))}
              className="absolute flex size-11 -translate-1/2 items-center justify-center"
              style={{ left: `${d.x}%`, top: `${d.y}%` }}
            >
              <span
                className={cn(
                  "aspect-square rounded-full",
                  on ? "bg-accent" : "bg-on-surface-variant",
                )}
                style={{ width: `${TRACK_RADIUS * 16}%` }}
              />
            </button>
          );
        })}
      </div>
      <div className="flex flex-1 flex-col gap-4">
        <GameStatus index={round} total={TRACK_LOADS.length} />
        <p className="text-center t-title-md" aria-live="polite">
          {phase === "cue"
            ? t("check.trackCue", { count: load })
            : phase === "move"
              ? t("check.trackMove")
              : t("check.trackPick", { done: picked.length, total: load })}
        </p>
        <BigButton disabled={phase !== "pick" || picked.length < load} onClick={confirm}>
          {t("common.next")}
        </BigButton>
      </div>
    </div>
  );
}
