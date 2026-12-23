import {
  createRng,
  isLastnTarget,
  LASTN_CELLS,
  LASTN_TRIALS,
  lastnScore,
  lastnSequence,
} from "@study/core";
import { cn, Keycap, MetaLabel, useLayoutClass } from "@study/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../shared/i18n";
import { BigButton } from "../../../shared/ui/Big";
import { Stat } from "./Stat";
import type { GameProps } from "./types";

const STEP_MS = 2500;
const ON_MS = 600;

/**
 * «Останні N» (робоча пам'ять): щокроку світиться клітинка; «Збіг» (або пробіл),
 * якщо вона та сама, що N кроків тому. Результат — влучення мінус хибні натискання, %.
 */
export function LastnGame({ startLevel, onFinish }: GameProps) {
  const t = useT();
  const n = Math.min(6, Math.max(1, Math.round(startLevel)));
  const landscape = useLayoutClass() === "compact-landscape";
  const size = landscape ? "w-[min(100%,calc(100dvh-8rem))]" : "w-full max-w-[min(100%,50dvh)]";
  const seq = useMemo(() => lastnSequence(createRng(), n), [n]);
  const [step, setStep] = useState(-1);
  const [lit, setLit] = useState(false);
  const [pressedNow, setPressedNow] = useState<"hit" | "false" | null>(null);
  const pressed = useRef<boolean[]>([]);
  const startedAt = useRef(performance.now());
  const done = useRef(false);

  // Такт: показ клітинки ON_MS, пауза до STEP_MS.
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    seq.forEach((_, i) => {
      const at = 800 + i * STEP_MS;
      timers.push(
        setTimeout(() => {
          setStep(i);
          setLit(true);
          setPressedNow(null);
        }, at),
      );
      timers.push(setTimeout(() => setLit(false), at + ON_MS));
    });
    timers.push(
      setTimeout(
        () => {
          if (done.current) return;
          done.current = true;
          const s = lastnScore(seq, n, pressed.current);
          onFinish({
            score: s.score,
            level: n,
            mistakes: s.misses + s.falseAlarms,
            durationMs: Math.round(performance.now() - startedAt.current),
          });
        },
        800 + seq.length * STEP_MS,
      ),
    );
    return () => timers.forEach(clearTimeout);
  }, [seq, n, onFinish]);

  const press = useCallback(() => {
    if (step < n || pressed.current[step]) return;
    pressed.current[step] = true;
    setPressedNow(isLastnTarget(seq, n, step) ? "hit" : "false");
  }, [step, n, seq]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        press();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  const cell = step >= 0 ? seq[step] : undefined;
  const trial = Math.max(0, step - n + 1);

  const header = (
    <div className="flex w-full items-end justify-between gap-4">
      <Stat label="N" value={n} />
      <MetaLabel strong>
        {step < n
          ? t("training.lastnWarmup")
          : t("training.lastnTrial", { n: trial, total: LASTN_TRIALS })}
      </MetaLabel>
    </div>
  );
  const grid = (
    <div className={cn("grid aspect-square shrink-0 grid-cols-3 gap-3", size)}>
      {Array.from({ length: LASTN_CELLS }, (_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: клітинки — фіксовані позиції
          key={i}
          className={cn(
            "rounded-lg border transition-state",
            lit && cell === i ? "border-accent bg-accent" : "border-transparent bg-surface",
          )}
        />
      ))}
    </div>
  );
  const controls = (
    <>
      <BigButton
        tone={pressedNow ? "quiet" : "accent"}
        onClick={press}
        disabled={step < n || Boolean(pressedNow)}
        className="w-full"
      >
        {t("training.match")}
        <Keycap className="ml-2">␣</Keycap>
      </BigButton>
      <p className="min-h-6 t-body-md text-on-surface-variant" aria-live="polite">
        {pressedNow === "hit"
          ? t("training.correct")
          : pressedNow === "false"
            ? t("training.lastnNoMatch")
            : ""}
      </p>
    </>
  );

  // Телефон горизонтально: сітка ліворуч, рахунок і кнопка праворуч.
  return landscape ? (
    <div className="flex items-center justify-center gap-6">
      {grid}
      <div className="flex w-56 flex-col gap-6">
        {header}
        {controls}
      </div>
    </div>
  ) : (
    <div className="mx-auto flex w-full max-w-[min(100%,50dvh)] flex-col items-center gap-6">
      {header}
      {grid}
      {controls}
    </div>
  );
}
