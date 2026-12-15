import { exponentOf } from "@study/finance-module";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { type Pt, smoothPath, yBounds } from "./chart";
import { MONEY_LOCALE } from "./format";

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

/** Підпис осі: ціла частина суми з групуванням (`2 000`), без float — ділення на 10^exp цілочисельне. */
export function axisLabel(minor: number, currency: string): string {
  const unit = 10 ** exponentOf(currency);
  return Math.round(minor / unit).toLocaleString(MONEY_LOCALE);
}

/** Не більше ~6 підписів осі X: перший, останній і рівномірно між ними. */
export function xTicks(count: number, max = 5): number[] {
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const step = (count - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => Math.round(i * step));
}

export function SrTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: [string, string];
  rows: [string, string][];
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th>{head[0]}</th>
          <th>{head[1]}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([a, b]) => (
          <tr key={a}>
            <td>{a}</td>
            <td>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface AreaChartProps {
  /** Значення по днях (мінімальні одиниці), індекс 0 — 1-ше число. */
  values: readonly number[];
  /** Серія порівняння (минулий місяць) — пунктир без заливки. */
  compare?: readonly number[];
  /** Скільки точок на осі X (днів у місяці). */
  length: number;
  currency: string;
  caption: string;
  compareLabel?: string;
  height?: number;
  label: (index: number) => string;
  format: (minor: number) => string;
  head: [string, string];
  /**
   * false — вісь Y від мінімуму даних, а не від нуля (капітал: зміни помітні на великій сумі).
   * Типово true.
   */
  fromZero?: boolean;
}

/**
 * Площа з плавним градієнтом акценту (~85% зверху → прозоро до осі) і лінією білий → акцент;
 * порівняння — тонкий фіолетовий пунктир (design/finance/screens/txs-dither.html, без дизерингу).
 */
export function AreaChart(props: AreaChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = svgId(useId());
  const height = props.height ?? 160;
  const padL = 44;
  const padR = 8;
  const padT = 10;
  const padB = 22;
  const [min, max] = yBounds([...props.values, ...(props.compare ?? [])], props.fromZero);
  const floor = Math.max(min, 0);
  const n = Math.max(2, props.length);
  const x = (i: number) => padL + ((width - padL - padR) * i) / (n - 1);
  const y = (v: number) => padT + (height - padT - padB) * (1 - (v - min) / (max - min));
  const pts = (vs: readonly number[]): Pt[] => vs.map((v, i) => ({ x: x(i), y: y(v) }));
  const line = smoothPath(pts(props.values));
  const last = props.values.length - 1;
  const area =
    props.values.length > 1 ? `${line} L${x(last)},${y(floor)} L${x(0)},${y(floor)} Z` : "";
  const ticks = min < 0 && props.fromZero !== false ? [min, 0, max] : [min, (min + max) / 2, max];
  return (
    <figure className="m-0 flex flex-col gap-1">
      {props.compareLabel && (
        <figcaption
          className="flex justify-end gap-4 t-mono-md text-on-surface-variant"
          aria-hidden
        >
          <span className="inline-flex items-center gap-2">
            <span className="inline-block size-2.5 rounded-sm bg-accent" />
            {props.caption}
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="inline-block w-3 border-t-2 border-dashed border-[var(--c-accent-purple)]" />
            {props.compareLabel}
          </span>
        </figcaption>
      )}
      <div ref={ref} style={{ height }} className="relative w-full" aria-hidden>
        {width > 0 && (
          <svg
            aria-hidden="true"
            width={width}
            height={height}
            className="absolute inset-0 overflow-visible"
          >
            <defs>
              <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: "var(--c-accent)", stopOpacity: 0.85 }} />
                <stop offset="0.55" style={{ stopColor: "var(--c-accent)", stopOpacity: 0.28 }} />
                <stop offset="1" style={{ stopColor: "var(--c-accent)", stopOpacity: 0 }} />
              </linearGradient>
              <linearGradient id={`${id}-line`} x1="0" y1="0" x2="1" y2="0">
                <stop
                  offset="0"
                  style={{
                    stopColor: "color-mix(in srgb, var(--c-on-surface) 70%, var(--c-accent))",
                  }}
                />
                <stop offset="1" style={{ stopColor: "var(--c-accent)" }} />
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
                  strokeDasharray={t === floor ? undefined : "2 4"}
                />
                <text
                  x={padL - 8}
                  y={y(t)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-on-surface-muted t-label-sm"
                >
                  {axisLabel(t, props.currency)}
                </text>
              </g>
            ))}
            {xTicks(n).map((i) => (
              <text
                key={i}
                x={x(i)}
                y={height - 4}
                // Крайні підписі — до краю, щоб довгі дати («15 груд») не обрізались.
                textAnchor={i === n - 1 && n > 2 ? "end" : "middle"}
                className="fill-on-surface-muted t-label-sm"
              >
                {props.label(i)}
              </text>
            ))}
            {props.compare && props.compare.length > 1 && (
              <path
                d={smoothPath(pts(props.compare))}
                fill="none"
                stroke="var(--c-accent-purple)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            )}
            {area && <path d={area} fill={`url(#${id}-fill)`} />}
            {props.values.length > 0 && (
              <path
                d={line}
                fill="none"
                stroke={`url(#${id}-line)`}
                strokeWidth={2}
                strokeLinecap="round"
              />
            )}
            {last >= 0 && (
              <circle cx={x(last)} cy={y(props.values[last] ?? 0)} r={4} fill="var(--c-accent)" />
            )}
          </svg>
        )}
      </div>
      <SrTable
        caption={props.caption}
        head={props.head}
        rows={props.values.map((v, i) => [props.label(i), props.format(v)])}
      />
    </figure>
  );
}

/** Біла плавна лінія на hero без заливки (Огляд): наростаючі витрати місяця. */
export function HeroLine(props: {
  values: readonly number[];
  length: number;
  caption: string;
  label: (index: number) => string;
  format: (minor: number) => string;
  head: [string, string];
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const height = props.height ?? 120;
  const pad = 6;
  const max = Math.max(1, ...props.values);
  const n = Math.max(2, props.length);
  const pts = props.values.map((v, i) => ({
    x: pad + ((width - 2 * pad) * i) / (n - 1),
    y: pad + (height - 2 * pad) * (1 - v / max),
  }));
  const end = pts.at(-1);
  return (
    <figure className="m-0">
      <div ref={ref} style={{ height }} className="w-full" aria-hidden>
        {width > 0 && pts.length > 0 && (
          <svg aria-hidden="true" width={width} height={height} className="overflow-visible">
            <line
              x1={pad}
              x2={width - pad}
              y1={height - pad}
              y2={height - pad}
              stroke="var(--c-on-hero)"
              strokeOpacity={0.25}
              strokeDasharray="2 4"
            />
            <path
              d={smoothPath(pts)}
              fill="none"
              stroke="var(--c-on-hero)"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {end && <circle cx={end.x} cy={end.y} r={4.5} fill="var(--c-on-hero)" />}
          </svg>
        )}
      </div>
      <SrTable
        caption={props.caption}
        head={props.head}
        rows={props.values.map((v, i) => [props.label(i), props.format(v)])}
      />
    </figure>
  );
}

/** Стовпці з плавним градієнтом білий → акцент, заокруглені зверху (доходи за джерелами). */
export function GradientBars(props: {
  items: readonly { key: string; label: string; value: number }[];
  currency: string;
  caption: string;
  format: (minor: number) => string;
  head: [string, string];
  height?: number;
}): ReactNode {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = svgId(useId());
  const height = props.height ?? 160;
  const padB = 22;
  const padT = 18;
  const max = Math.max(1, ...props.items.map((i) => i.value));
  const n = Math.max(1, props.items.length);
  const slot = width / n;
  const bw = Math.min(56, slot * 0.56);
  return (
    <figure className="m-0">
      <div ref={ref} style={{ height }} className="w-full" aria-hidden>
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={height} className="overflow-visible">
            <defs>
              <linearGradient id={`${id}-bar`} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0"
                  style={{
                    stopColor: "color-mix(in srgb, var(--c-on-surface) 60%, var(--c-accent))",
                  }}
                />
                <stop offset="0.6" style={{ stopColor: "var(--c-accent)" }} />
                <stop offset="1" style={{ stopColor: "var(--c-accent)", stopOpacity: 0.55 }} />
              </linearGradient>
            </defs>
            <line
              x1={0}
              x2={width}
              y1={height - padB}
              y2={height - padB}
              stroke="var(--c-outline-variant)"
            />
            {props.items.map((it, i) => {
              const h = Math.max(2, ((height - padB - padT) * it.value) / max);
              const cx = slot * i + slot / 2;
              const x0 = cx - bw / 2;
              const y0 = height - padB - h;
              const r = Math.min(6, bw / 2, h);
              const d = `M${x0},${height - padB} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${height - padB} Z`;
              return (
                <g key={it.key}>
                  <path d={d} fill={`url(#${id}-bar)`} />
                  <text
                    x={cx}
                    y={y0 - 6}
                    textAnchor="middle"
                    className="fill-on-surface-variant t-label-sm"
                  >
                    {axisLabel(it.value, props.currency)}
                  </text>
                  <text
                    x={cx}
                    y={height - 4}
                    textAnchor="middle"
                    className="fill-on-surface-muted t-label-sm"
                  >
                    {it.label.length > 10 ? `${it.label.slice(0, 9)}…` : it.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <SrTable
        caption={props.caption}
        head={props.head}
        rows={props.items.map((it) => [it.label, props.format(it.value)])}
      />
    </figure>
  );
}
