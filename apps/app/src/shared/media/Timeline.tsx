import { formatTimecode } from "@study/core";
import { cn } from "@study/ui";
import { useT } from "../i18n";

/** Шкала часу: жовта заливка, риски — місця з новими словами. Керується і з клавіатури. */
export function Timeline({
  second,
  duration,
  ticks = [],
  onSeek,
  className,
}: {
  second: number;
  /** мс */
  duration: number;
  /** мс */
  ticks?: readonly number[];
  onSeek: (ms: number) => void;
  className?: string;
}) {
  const t = useT();
  const total = Math.max(1, duration);
  const pct = (ms: number) => `${Math.min(100, Math.max(0, (ms / total) * 100))}%`;
  return (
    <div className={cn("flex flex-col", className)}>
      <div className="relative flex h-6 items-center touch:h-8">
        <div className="absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-track">
          <div className="h-full rounded-full bg-accent" style={{ width: pct(second * 1000) }} />
        </div>
        {duration > 0 &&
          ticks.map((ms) => (
            <span
              key={ms}
              aria-hidden="true"
              className="absolute h-3 w-0.5 rounded-full bg-word-learning"
              style={{ left: pct(ms) }}
            />
          ))}
        <input
          type="range"
          min={0}
          max={Math.max(1, Math.round(duration / 1000))}
          step={1}
          value={second}
          onChange={(e) => onSeek(Number(e.target.value) * 1000)}
          aria-label={t("player.seek")}
          aria-valuetext={formatTimecode(second * 1000)}
          className="peer absolute inset-0 size-full cursor-pointer opacity-0"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute size-3.5 -translate-x-1/2 rounded-full bg-on-surface peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-on-surface"
          style={{ left: pct(second * 1000) }}
        />
      </div>
      <div className="flex justify-between t-mono-md text-on-surface-variant tabular-nums">
        <span>{formatTimecode(second * 1000)}</span>
        <span>{duration > 0 ? formatTimecode(duration) : ""}</span>
      </div>
    </div>
  );
}
