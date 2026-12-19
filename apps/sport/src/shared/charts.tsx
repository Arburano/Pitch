// SVG-графіки Sport (як у Finance): плавна лінія акценту з градієнтом і крапками рекордів,
// стовпці тижнів, смуги підходів проти цілі. Кожен графік має sr-only таблицю-двійника.

import { cn } from "@study/ui";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { axisTicks, monthStarts, smoothPath, zeroTicks } from "./chart";

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const svgId = (id: string) => `c${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;

/** Прихована таблиця з тими самими даними (графік — не єдине джерело). */
export function SrTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: readonly string[];
  rows: readonly (readonly string[])[];
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: рядки — позиції ряду
          <tr key={i}>
            {r.map((c, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: колонки фіксовані
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface TrendPoint {
  /** YYYY-MM-DD (підписи місяців на осі X). */
  date: string;
  value: number;
  pr?: boolean;
  /** Підказка по тапу й рядок таблиці: «15 груд · 80 × 8». */
  tip: string;
}

/**
 * Лінія з градієнтом акценту (згори ~45 % → прозоро), крапки рекордів і кінцева точка.
 * Тап / наведення — підказка найближчої точки.
 */
export function TrendChart({
  points,
  caption,
  head,
  axis,
  month,
  height = 160,
}: {
  points: readonly TrendPoint[];
  caption: string;
  head: [string, string];
  /** Підпис поділки осі Y. */
  axis: (v: number) => string;
  /** Підпис місяця для дати. */
  month: (date: string) => string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = svgId(useId());
  const [hover, setHover] = useState<number | null>(null);
  const ticks = axisTicks(points.map((p) => p.value));
  const lo = ticks[0] ?? 0;
  const hi = ticks[ticks.length - 1] ?? 1;
  const padL = 34;
  const padR = 10;
  const padT = 10;
  const padB = 22;
  const n = points.length;
  const plotW = Math.max(0, width - padL - padR);
  const x = (i: number) => padL + (n <= 1 ? plotW / 2 : (plotW * i) / (n - 1));
  const y = (v: number) => padT + (height - padT - padB) * (1 - (v - lo) / (hi - lo || 1));
  const pts = points.map((p, i) => ({ x: x(i), y: y(p.value) }));
  const line = smoothPath(pts);
  const area = n > 1 ? `${line} L${x(n - 1)},${y(lo)} L${x(0)},${y(lo)} Z` : "";
  const months = monthStarts(points.map((p) => p.date));
  const active = hover !== null ? points[hover] : undefined;

  const pick = (clientX: number, el: Element) => {
    if (n === 0) return;
    const rect = el.getBoundingClientRect();
    const rel = (clientX - rect.left - padL) / Math.max(1, plotW);
    setHover(Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1)))));
  };

  return (
    <figure className="m-0">
      <div ref={ref} style={{ height }} className="relative w-full select-none">
        {width > 0 && (
          <svg
            aria-hidden="true"
            width={width}
            height={height}
            className="absolute inset-0 overflow-visible"
            onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
            onPointerMove={(e) => e.pointerType === "mouse" && pick(e.clientX, e.currentTarget)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setHover(null)}
          >
            <defs>
              <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: "var(--c-accent)", stopOpacity: 0.45 }} />
                <stop offset="1" style={{ stopColor: "var(--c-accent)", stopOpacity: 0 }} />
              </linearGradient>
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--c-outline-variant)"
                  strokeDasharray="2 4"
                />
                <text
                  x={padL - 6}
                  y={y(t)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-on-surface-muted t-label-sm"
                >
                  {axis(t)}
                </text>
              </g>
            ))}
            {months.map((i) => (
              <text
                key={i}
                x={x(i)}
                y={height - 4}
                textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
                className="fill-on-surface-muted t-label-sm normal-case"
              >
                {month(points[i]?.date ?? "")}
              </text>
            ))}
            {area && <path d={area} fill={`url(#${id}-fill)`} />}
            {n > 1 && (
              <path
                d={line}
                fill="none"
                stroke="var(--c-accent)"
                strokeWidth={2}
                strokeLinecap="round"
              />
            )}
            {points.map((p, i) =>
              p.pr || i === n - 1 ? (
                <circle
                  key={p.date + String(i)}
                  cx={x(i)}
                  cy={y(p.value)}
                  r={i === n - 1 ? 4.5 : 3.5}
                  fill="var(--c-accent)"
                  stroke="var(--c-surface)"
                  strokeWidth={1.5}
                />
              ) : null,
            )}
            {active && hover !== null && (
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={padT}
                y2={height - padB}
                stroke="var(--c-on-surface-muted)"
                strokeDasharray="2 3"
              />
            )}
            <rect x={0} y={0} width={width} height={height} fill="transparent" />
          </svg>
        )}
        {active && hover !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md bg-surface-highest px-2 py-1 t-body-md whitespace-nowrap text-on-surface"
            style={{
              left: Math.min(Math.max(x(hover), 70), Math.max(70, width - 70)),
            }}
          >
            {active.tip}
          </div>
        )}
      </div>
      <SrTable caption={caption} head={head} rows={points.map((p) => [p.date, p.tip])} />
    </figure>
  );
}

export interface WeekBar {
  date: string;
  value: number;
  /** Позначка над стовпцем (розвантаження — «D»). */
  mark?: string;
  accent?: boolean;
  tip: string;
}

/** Стовпці по тижнях (обсяг, підходи): сірі, поточний / виділені — акцент. */
export function WeekBars({
  bars,
  caption,
  head,
  axis,
  month,
  height = 132,
}: {
  bars: readonly WeekBar[];
  caption: string;
  head: [string, string];
  axis: (v: number) => string;
  month: (date: string) => string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = svgId(useId());
  const ticks = zeroTicks(Math.max(0, ...bars.map((b) => b.value)));
  const hi = ticks[ticks.length - 1] || 1;
  const padL = 30;
  const padT = 14;
  const padB = 20;
  const n = Math.max(1, bars.length);
  const slot = Math.max(0, width - padL) / n;
  const barW = Math.max(2, Math.min(28, slot * 0.68));
  const y = (v: number) => padT + (height - padT - padB) * (1 - v / hi);
  const months = monthStarts(bars.map((b) => b.date));
  return (
    <figure className="m-0">
      <div ref={ref} style={{ height }} className="relative w-full" aria-hidden>
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={height} className="absolute inset-0">
            <defs>
              <linearGradient id={`${id}-bar`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: "var(--c-accent)" }} />
                <stop offset="1" style={{ stopColor: "var(--c-accent)", stopOpacity: 0.45 }} />
              </linearGradient>
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={padL}
                  x2={width}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--c-outline-variant)"
                  strokeDasharray={t === 0 ? undefined : "2 4"}
                />
                <text
                  x={padL - 6}
                  y={y(t)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-on-surface-muted t-label-sm"
                >
                  {axis(t)}
                </text>
              </g>
            ))}
            {bars.map((b, i) => {
              const cx = padL + slot * i + slot / 2;
              const top = y(b.value);
              return (
                <g key={b.date}>
                  {b.value > 0 && (
                    <rect
                      x={cx - barW / 2}
                      y={top}
                      width={barW}
                      height={Math.max(0, y(0) - top)}
                      rx={Math.min(4, barW / 3)}
                      fill={b.accent ? `url(#${id}-bar)` : "var(--c-surface-highest)"}
                    />
                  )}
                  {b.mark && (
                    <text
                      x={cx}
                      y={top - 4}
                      textAnchor="middle"
                      className="fill-on-surface-variant t-label-sm"
                    >
                      {b.mark}
                    </text>
                  )}
                </g>
              );
            })}
            {months.map((i) => (
              <text
                key={i}
                x={padL + slot * i + slot / 2}
                y={height - 4}
                textAnchor={i === 0 ? "start" : "middle"}
                className="fill-on-surface-muted t-label-sm normal-case"
              >
                {month(bars[i]?.date ?? "")}
              </text>
            ))}
          </svg>
        )}
      </div>
      <SrTable caption={caption} head={head} rows={bars.map((b) => [b.date, b.tip])} />
    </figure>
  );
}

export type TargetState = "none" | "low" | "target" | "over" | "recovering";

export interface TargetRow {
  id: string;
  label: string;
  value: number;
  valueText: string;
  state: TargetState;
  stateLabel: string;
}

/**
 * Смуги «підходи проти цілі»: пунктирні межі цілі, нижче цілі — сіре, у цілі й понад — акцент,
 * «відновлюється» — штрихування. Стан підписаний (не лише колір): `sr-only` і `title`.
 */
export function TargetBars({
  rows,
  min,
  max,
  onSelect,
  selected,
}: {
  rows: readonly TargetRow[];
  min: number;
  max: number;
  onSelect?: (id: string) => void;
  selected?: string | null;
}) {
  const scale = Math.max(max * 1.15, ...rows.map((r) => r.value)) || 1;
  const pct = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
  return (
    <ul className="flex flex-col">
      {rows.map((r) => {
        const body: ReactNode = (
          <>
            <span className="t-body-md w-28 shrink-0 truncate text-left text-on-surface">
              {r.label}
            </span>
            <span className="relative h-2.5 min-w-0 flex-1 rounded-full bg-surface-high">
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  r.state === "low" && "bg-outline",
                  (r.state === "target" || r.state === "over") && "bg-accent",
                  r.state === "recovering" && "bg-recovering",
                )}
                style={{ width: pct(r.value) }}
              />
              <span
                className="absolute -inset-y-1 border-l border-dashed border-on-surface-muted"
                style={{ left: pct(min) }}
              />
              <span
                className="absolute -inset-y-1 border-l border-dashed border-on-surface-muted"
                style={{ left: pct(max) }}
              />
            </span>
            <span
              className={cn(
                "t-title-md w-10 shrink-0 text-right tabular-nums",
                r.state === "none" || r.state === "low"
                  ? "text-on-surface-variant"
                  : "text-on-surface",
              )}
            >
              {r.valueText}
            </span>
            <span className="sr-only">{r.stateLabel}</span>
          </>
        );
        return (
          <li key={r.id}>
            {onSelect ? (
              <button
                type="button"
                title={r.stateLabel}
                aria-pressed={selected === r.id}
                onClick={() => onSelect(r.id)}
                className={cn(
                  "flex min-h-11 w-full items-center gap-3 rounded-md px-1 transition-state hover:bg-surface-high",
                  selected === r.id && "bg-surface-high",
                )}
              >
                {body}
              </button>
            ) : (
              <div title={r.stateLabel} className="flex min-h-9 items-center gap-3 px-1">
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
