import { cn, Icon } from "@study/ui";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { type ClockEntry, type ClockState, clockState, formatClock } from "../../shared/timer";

/**
 * Поточний час для годинника: один setInterval на компонент, перемальовується лише він.
 * Значення завжди рахуються з полів запису (`clockState`), тож пропущені тики нічого не ламають.
 */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

const useClock = (entry: ClockEntry): ClockState => {
  const running = entry.endedAt === null && entry.pausedAt === null;
  return clockState(entry, useNow(running));
};

/** Цифри на годиннику: лишок для помодоро, минуле для секундоміра, понад план — «+MM:SS». */
const shownMs = (s: ClockState) =>
  s.overrun ? s.overrunMs : s.remainingMs !== null ? s.remainingMs : s.elapsedMs;

/** Кільце прогресу: SVG з pathLength 100; анімація дуги вимикається з prefers-reduced-motion. */
function Ring({ s, stroke, className }: { s: ClockState; stroke: number; className?: string }) {
  const stopwatch = s.plannedMs === null;
  const progress = stopwatch ? 1 : s.progress;
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={cn("-rotate-90", className)}>
      <circle
        cx="50"
        cy="50"
        r={50 - stroke / 2}
        fill="none"
        strokeWidth={stroke}
        className="stroke-surface-high"
      />
      <circle
        cx="50"
        cy="50"
        r={50 - stroke / 2}
        fill="none"
        strokeWidth={stroke}
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray="100"
        strokeDashoffset={100 * (1 - progress)}
        className={cn(
          "transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none",
          s.paused
            ? "stroke-on-surface-muted"
            : s.overrun || stopwatch
              ? "stroke-accent/45"
              : "stroke-accent",
        )}
      />
    </svg>
  );
}

/** Малий годинник міні-панелі: кільце з іконкою стану + цифри. */
export function MiniClock({ entry }: { entry: ClockEntry }) {
  const { t } = useI18n();
  const s = useClock(entry);
  return (
    <>
      <span className="relative flex size-10 shrink-0 items-center justify-center">
        <Ring s={s} stroke={10} className="absolute inset-0 size-full" />
        <Icon
          name={s.paused ? "pause" : s.plannedMs === null ? "timer" : "avg_pace"}
          size={18}
          className={s.paused ? "text-on-surface-muted" : "text-accent"}
        />
      </span>
      <span
        className={cn(
          "t-title shrink-0 tabular-nums",
          s.paused ? "text-on-surface-muted" : s.overrun ? "text-accent/80" : "text-on-surface",
        )}
      >
        <span className="sr-only">
          {s.paused
            ? t("timer.paused")
            : s.overrun
              ? ""
              : t(s.remainingMs !== null ? "timer.left" : "timer.elapsed")}{" "}
        </span>
        {s.overrun ? "+" : ""}
        {formatClock(shownMs(s))}
      </span>
    </>
  );
}

/** Великий годинник повного таймера: кільце, цифри, підпис і рядок «понад план». */
export function LargeClock({ entry }: { entry: ClockEntry }) {
  const { t } = useI18n();
  const s = useClock(entry);
  const caption = s.paused
    ? t("timer.paused")
    : s.overrun
      ? t("timer.elapsed")
      : t(s.remainingMs !== null ? "timer.left" : "timer.elapsed");
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative flex size-60 items-center justify-center landscape:size-44">
        <Ring s={s} stroke={5} className="absolute inset-0 size-full" />
        <div className="flex flex-col items-center gap-1">
          <span
            role="timer"
            aria-live="off"
            className={cn("t-clock", s.paused ? "text-on-surface-muted" : "text-on-surface")}
          >
            {formatClock(s.overrun ? s.elapsedMs : shownMs(s))}
          </span>
          <span className="t-caption tracking-wide text-on-surface-muted uppercase">{caption}</span>
        </div>
      </div>
      {s.overrun && (
        <p className="t-label rounded-full bg-accent-container px-3 py-1 text-accent/80 tabular-nums">
          {t("timer.overrun", { time: formatClock(s.overrunMs) })}
        </p>
      )}
    </div>
  );
}
