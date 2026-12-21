import { cn } from "@study/ui";
import { type ReactNode, useId } from "react";
import { arcSegments, niceMax, type Pt, smoothPath } from "./chart";
import { axisLabel, SrTable, useWidth, xTicks } from "./charts";

const svgId = (id: string) => `a${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;

export interface Segment {
  key: string;
  value: number;
  /** CSS-колір (токен): `var(--c-cat-3)`. */
  color: string;
  opacity?: number;
  /** Куди веде тап по сектору (`#/…`). */
  href?: string;
}

export interface Ring {
  segments: readonly Segment[];
  /** Знаменник кола (ліміт бюджету); типово — сума сегментів. */
  total?: number;
  width: number;
}

/**
 * Кільце (одне чи кілька вкладених): сегменти по колу з проміжками, під ними — доріжка.
 * Зовнішнє — категорії, внутрішнє — підкатегорії (Структура) або одне кільце (Бюджет).
 */
export function Donut({
  size,
  rings,
  center,
  caption,
  head,
  rows,
}: {
  size: number;
  rings: readonly Ring[];
  center: ReactNode;
  caption: string;
  head: [string, string];
  rows: [string, string][];
}) {
  const ringR: number[] = [];
  let edge = size / 2;
  for (const ring of rings) {
    ringR.push(edge - ring.width / 2);
    edge -= ring.width + 4;
  }
  return (
    <figure className="m-0 flex justify-center">
      <div className="relative" style={{ width: size, height: size }} aria-hidden>
        <svg
          aria-hidden="true"
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
        >
          {rings.map((ring, ri) => {
            const r = ringR[ri] ?? 0;
            const c = 2 * Math.PI * r;
            const total = ring.total ?? ring.segments.reduce((a, s) => a + s.value, 0);
            const arcs = arcSegments(
              ring.segments.map((s) => s.value),
              total,
            );
            const gap = ring.segments.length > 1 ? Math.min(3, c / 200) : 0;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: кільця не переставляються
              <g key={ri}>
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke="var(--c-surface-high)"
                  strokeWidth={ring.width}
                />
                {ring.segments.map((s, i) => {
                  const a = arcs[i];
                  if (!a || a.length <= 0) return null;
                  const len = Math.max(0.5, a.length * c - gap);
                  return (
                    // biome-ignore lint/a11y/noStaticElementInteractions: графік — aria-hidden; ті самі посилання для клавіатури й скрінрідера — у списку поруч
                    <circle
                      key={s.key}
                      cx={size / 2}
                      cy={size / 2}
                      r={r}
                      fill="none"
                      stroke={s.color}
                      strokeOpacity={s.opacity ?? 1}
                      strokeWidth={ring.width}
                      strokeDasharray={`${len} ${c}`}
                      strokeDashoffset={-a.start * c}
                      className={s.href ? "cursor-pointer" : undefined}
                      onClick={
                        s.href
                          ? () => {
                              location.hash = s.href ?? "";
                            }
                          : undefined
                      }
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {center}
        </div>
      </div>
      <SrTable caption={caption} head={head} rows={rows} />
    </figure>
  );
}

/** Стовпці місяців як вибір місяця: вибраний — світлий, решта — графітові. */
export function MonthBars({
  items,
  selected,
  onSelect,
  label,
  height = 72,
}: {
  items: readonly { key: string; label: string; value: number; title: string }[];
  selected: string;
  onSelect(key: string): void;
  label: string;
  height?: number;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <fieldset className="m-0 flex min-w-0 items-end gap-2 border-0 p-0">
      <legend className="sr-only">{label}</legend>
      {items.map((it) => {
        const on = it.key === selected;
        return (
          <button
            key={it.key}
            type="button"
            aria-pressed={on}
            aria-label={it.title}
            onClick={() => onSelect(it.key)}
            className="group flex min-w-0 flex-1 flex-col items-center gap-1.5"
          >
            <span className="flex w-full items-end" style={{ height }}>
              <span
                className={cn(
                  "w-full rounded-sm transition-state",
                  on ? "bg-on-surface" : "bg-surface-high group-hover:bg-surface-highest",
                )}
                style={{ height: `${Math.max(4, Math.round((it.value / max) * 100))}%` }}
              />
            </span>
            <span
              className={cn(
                "t-label-sm normal-case",
                on ? "text-on-surface" : "text-on-surface-muted",
              )}
            >
              {it.label}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  values: readonly number[];
}

/** Кілька ліній по місяцях (2px, пунктирна сітка, ≤6 підписів осі X). */
export function MultiLine({
  series,
  labels,
  currency,
  caption,
  format,
  height = 180,
}: {
  series: readonly LineSeries[];
  labels: readonly string[];
  currency: string;
  caption: string;
  format: (minor: number) => string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const padL = 44;
  const padR = 8;
  const padT = 10;
  const padB = 22;
  const n = Math.max(2, labels.length);
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const x = (i: number) =>
    labels.length === 1 ? (padL + width - padR) / 2 : padL + ((width - padL - padR) * i) / (n - 1);
  const y = (v: number) => padT + (height - padT - padB) * (1 - v / max);
  const ticks = [0, max / 4, max / 2, (max * 3) / 4, max];
  return (
    <figure className="m-0">
      <div ref={ref} style={{ height }} className="w-full" aria-hidden>
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={height} className="overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--c-outline-variant)"
                  strokeDasharray={t === 0 ? undefined : "2 4"}
                />
                <text
                  x={padL - 8}
                  y={y(t)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-on-surface-muted t-label-sm"
                >
                  {axisLabel(t, currency)}
                </text>
              </g>
            ))}
            {xTicks(labels.length, 6).map((i) => (
              <text
                key={i}
                x={x(i)}
                y={height - 4}
                textAnchor="middle"
                className="fill-on-surface-muted t-label-sm"
              >
                {labels[i]}
              </text>
            ))}
            {series.map((s) => {
              const pts: Pt[] = s.values.map((v, i) => ({ x: x(i), y: y(v) }));
              const end = pts.at(-1);
              return (
                <g key={s.key}>
                  <path
                    d={smoothPath(pts)}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {end && <circle cx={end.x} cy={end.y} r={3.5} fill={s.color} />}
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th />
            {labels.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: підписи місяців можуть повторюватися між роками
              <th key={i}>{l}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {series.map((s) => (
            <tr key={s.key}>
              <th>{s.label}</th>
              {s.values.map((v, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: позиція = місяць
                <td key={i}>{format(v)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Маленька лінія тренду (рядок «Зросли»). */
export function Sparkline({
  values,
  color,
  width = 72,
  height = 24,
}: {
  values: readonly number[];
  color: string;
  width?: number;
  height?: number;
}) {
  const max = Math.max(1, ...values);
  const n = Math.max(2, values.length);
  const pts = values.map((v, i) => ({
    x: 2 + ((width - 4) * i) / (n - 1),
    y: 2 + (height - 4) * (1 - v / max),
  }));
  const end = pts.at(-1);
  return (
    <svg aria-hidden="true" width={width} height={height} className="shrink-0 overflow-visible">
      <path d={smoothPath(pts)} fill="none" stroke={color} strokeWidth={1.75} />
      {end && <circle cx={end.x} cy={end.y} r={2.5} fill={color} />}
    </svg>
  );
}

/** Стовпці з накопиченням (категорії одна над одною), заокруглені сегменти з проміжком. */
export function StackedBars({
  items,
  currency,
  caption,
  head,
  format,
  height = 170,
}: {
  items: readonly { key: string; label: string; total: number; segments: readonly Segment[] }[];
  currency: string;
  caption: string;
  head: [string, string];
  format: (minor: number) => string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const padB = 22;
  const padT = 16;
  const max = Math.max(1, ...items.map((i) => i.total));
  const n = Math.max(1, items.length);
  const slot = width / n;
  const bw = Math.min(40, slot * 0.6);
  const scale = (height - padB - padT) / max;
  return (
    <figure className="m-0">
      <div ref={ref} style={{ height }} className="w-full" aria-hidden>
        {width > 0 && (
          <svg aria-hidden="true" width={width} height={height} className="overflow-visible">
            <line
              x1={0}
              x2={width}
              y1={height - padB}
              y2={height - padB}
              stroke="var(--c-outline-variant)"
            />
            {items.map((it, i) => {
              const cx = slot * i + slot / 2;
              let top = height - padB;
              return (
                <g key={it.key}>
                  {it.segments.map((s) => {
                    const h = s.value * scale;
                    if (h <= 0) return null;
                    top -= h;
                    return (
                      <rect
                        key={s.key}
                        x={cx - bw / 2}
                        y={top + 1}
                        width={bw}
                        height={Math.max(1, h - 2)}
                        rx={Math.min(3, Math.max(0, (h - 2) / 2))}
                        fill={s.color}
                        fillOpacity={s.opacity ?? 1}
                      />
                    );
                  })}
                  {it.total > 0 && (
                    <text
                      x={cx}
                      y={top - 5}
                      textAnchor="middle"
                      className="fill-on-surface-variant t-label-sm"
                    >
                      {axisLabel(it.total, currency)}
                    </text>
                  )}
                  <text
                    x={cx}
                    y={height - 4}
                    textAnchor="middle"
                    className="fill-on-surface-muted t-label-sm"
                  >
                    {it.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <SrTable
        caption={caption}
        head={head}
        rows={items.map((it) => [it.label, format(it.total)])}
      />
    </figure>
  );
}

/** Кільце виконання ліміту з % у центрі; понад 100% — червоне повне коло. */
export function RingProgress({ bp, size = 44 }: { bp: number; size?: number }) {
  const id = svgId(useId());
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const over = bp > 10000;
  const frac = Math.min(1, Math.max(0, bp / 10000));
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <svg aria-hidden="true" width={size} height={size} className="-rotate-90" id={id}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--c-surface-high)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={over ? "var(--c-danger)" : "var(--c-accent)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${frac * c} ${c}`}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center t-label-sm normal-case tabular-nums">
        {Math.round(bp / 100)}%
      </span>
    </span>
  );
}
