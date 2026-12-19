import { cn } from "@study/ui";
import { useId, useMemo } from "react";
import { type BodyView, CROPS, type CropName, type Muscle, paths, silhouette } from "./bodymap";

/** Рівень мʼяза: 0 — не було, 1–4 — кроки тепла, `r` — відновлюється (штрихування). */
export type MuscleLevel = 0 | 1 | 2 | 3 | 4 | "r";
export type MuscleLevels = Partial<Record<Muscle, MuscleLevel>>;

const SILHOUETTE = silhouette();
const PATHS: Record<BodyView, ReturnType<typeof paths>> = {
  front: paths("front"),
  back: paths("back"),
};

export interface BodyMapProps {
  view: BodyView;
  levels: MuscleLevels;
  /** Ширина, px (висота — з кадру). */
  width: number;
  crop?: CropName;
  /** Мала карта (40–60 px): товстіші зазори, тьмяніші неактивні мʼязи. */
  mini?: boolean;
  /** Підпис для скрінрідера; без нього карта декоративна. */
  label?: string;
  className?: string;
  /**
   * Тап по мʼязу (уся група). Кнопковий еквівалент — рядки списку поруч: самі форми не
   * фокусуються з клавіатури.
   */
  onSelect?: (muscle: Muscle) => void;
  /** Виділена група — світлий контур. */
  selected?: Muscle | null;
}

/**
 * Карта мʼязів (design/sport/body): фігура `--sp-body-fill`, контур `--sp-body-line`, мʼязи —
 * `--sp-muscle-0` або тепло `--c-heat-N`. Кожен `<path>` має `data-muscle` (група) й id форми.
 */
export function BodyMap({
  view,
  levels,
  width,
  crop = "full",
  mini,
  label,
  className,
  onSelect,
  selected,
}: BodyMapProps) {
  const uid = useId().replace(/:/g, "");
  const box = CROPS[crop];
  const height = (width * box[3]) / box[2];
  const gap = mini ? 2.2 : 1.5;
  const line = mini ? 2.4 : 1.8;
  const muscles = useMemo(() => PATHS[view], [view]);
  const fill = (m: Muscle) => {
    const v = levels[m] ?? 0;
    if (v === "r") return `url(#${uid}-rec)`;
    return v ? `var(--c-heat-${v})` : "var(--sp-muscle-0)";
  };
  return (
    <svg
      className={cn("bodymap shrink-0", mini && "mini", onSelect && "cursor-pointer", className)}
      width={width}
      height={height}
      viewBox={box.join(" ")}
      data-view={view}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      onClick={
        onSelect
          ? (e) => {
              const m = (e.target as Element).getAttribute("data-muscle");
              if (m) onSelect(m as Muscle);
            }
          : undefined
      }
    >
      <defs>
        <pattern
          id={`${uid}-rec`}
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="4" height="4" fill="var(--c-heat-1)" />
          <rect width="1.6" height="4" fill="var(--c-accent)" />
        </pattern>
      </defs>
      <g
        fill="var(--sp-body-line)"
        stroke="var(--sp-body-line)"
        strokeWidth={line}
        strokeLinejoin="round"
      >
        {SILHOUETTE.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g fill="var(--sp-body-fill)">
        {SILHOUETTE.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g stroke="var(--sp-body-fill)" strokeWidth={gap} strokeLinejoin="round">
        {muscles.map((p) => (
          <path
            key={p.id}
            id={`${uid}-${p.id}`}
            data-muscle={p.muscle}
            data-level={levels[p.muscle] ?? 0}
            d={p.d}
            fill={fill(p.muscle)}
          />
        ))}
      </g>
      {selected && (
        <g fill="none" stroke="var(--c-on-surface)" strokeWidth={1.2} pointerEvents="none">
          {muscles
            .filter((p) => p.muscle === selected)
            .map((p) => (
              <path key={p.id} d={p.d} />
            ))}
        </g>
      )}
    </svg>
  );
}

/** Рівні карти з основних (4) і допоміжних (2) мʼязів. */
export function levelsOf(
  primary: readonly Muscle[],
  secondary: readonly Muscle[] = [],
): MuscleLevels {
  const out: MuscleLevels = {};
  for (const m of secondary) out[m] = 2;
  for (const m of primary) out[m] = 4;
  return out;
}

/** Групи, які краще видно ззаду (вид малої карти). */
export const BACK_MUSCLES = new Set<Muscle>([
  "lats",
  "traps",
  "lowerback",
  "hamstrings",
  "glutes",
  "triceps",
  "calves",
]);
const LOWER = new Set<Muscle>(["quads", "hamstrings", "glutes", "adductors", "calves"]);
const TORSO = new Set<Muscle>(["abs", "obliques", "lowerback"]);

/** Кадр малої карти за основним мʼязом. */
export function cropFor(primary: readonly Muscle[]): "upper" | "torso" | "lower" {
  const m = primary[0];
  if (m && LOWER.has(m)) return "lower";
  if (m && TORSO.has(m)) return "torso";
  return "upper";
}

/** Вид малої карти: ззаду, якщо хоч один основний мʼяз краще видно ззаду. */
export const viewFor = (primary: readonly Muscle[]): BodyView =>
  primary.some((m) => BACK_MUSCLES.has(m)) ? "back" : "front";
