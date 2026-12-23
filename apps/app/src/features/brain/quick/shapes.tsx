import type { Direction, QuickStageId } from "@study/core";
import { cn } from "@study/ui";

const TURN: Record<Direction, number> = { left: -45, up: 0, right: 45 };
export function Arrow({ to, className }: { to: Direction; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M12 20V5M5.5 11 12 4.5l6.5 6.5"
        transform={`rotate(${TURN[to]} 12 12)`}
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Заокруглений шестикутник; `lit` — той, на який дивитись. */
export function Hex({ lit, arrow }: { lit?: boolean; arrow?: Direction }) {
  return (
    <span className="relative flex size-full items-center justify-center">
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden="true">
        <path
          d="M50 12 83 31V69L50 88 17 69V31Z"
          strokeWidth="14"
          strokeLinejoin="round"
          className={
            lit
              ? "fill-(--c-accent) stroke-(--c-accent)"
              : "fill-(--c-surface-high) stroke-(--c-surface-high)"
          }
        />
        {!arrow && <circle cx="50" cy="50" r="13" className="fill-(--c-bg)" />}
      </svg>
      {arrow && (
        <Arrow
          to={arrow}
          className={cn("relative size-1/2", lit ? "text-on-accent" : "text-on-surface-variant")}
        />
      )}
    </span>
  );
}

/** Поле 2×2: біт маски — зафарбована клітинка. */
export function Figure({ mask, className }: { mask: number; className?: string }) {
  return (
    <span
      className={cn(
        "grid aspect-square grid-cols-2 gap-1.5 rounded-md bg-surface-high p-2",
        className,
      )}
    >
      {[1, 2, 4, 8].map((bit) => (
        <span key={bit} className={cn("rounded-[14%]", mask & bit ? "bg-accent" : "bg-bg/45")} />
      ))}
    </span>
  );
}

/** Коло з точками на сітці 3×3. */
export function Dots({ cells, lit }: { cells: readonly number[]; lit?: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className="size-full" aria-hidden="true">
      <circle
        cx="50"
        cy="50"
        r="48"
        className={lit ? "fill-(--c-accent)" : "fill-(--c-surface-high)"}
      />
      {cells.map((c) => (
        <circle
          key={c}
          cx={50 + ((c % 3) - 1) * 22}
          cy={50 + (Math.floor(c / 3) - 1) * 22}
          r="8.5"
          className={lit ? "fill-(--c-on-accent)" : "fill-(--c-on-surface)"}
        />
      ))}
    </svg>
  );
}

/** Предмет етапу на картці перед початком: те саме, що буде у вправі. */
export function StageArt({ id }: { id: QuickStageId }) {
  return (
    <div aria-hidden="true" className="relative mx-auto aspect-square w-[min(17rem,46dvh)]">
      {id === "attention" && (
        <div className="grid size-full grid-cols-3 gap-2">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <Hex key={i} lit={i === 4} arrow={i === 4 ? "right" : undefined} />
          ))}
        </div>
      )}
      {id === "memory" &&
        [
          [22, 26, 1],
          [70, 18, 2],
          [48, 56, 3],
          [82, 74, 4],
          [16, 80, 5],
        ].map(([x, y, n]) => (
          <span
            key={n}
            className="absolute flex size-1/5 -translate-1/2 items-center justify-center rounded-full bg-accent t-title-lg text-on-accent"
            style={{ left: `${x}%`, top: `${y}%`, opacity: 1 - ((n ?? 1) - 1) * 0.18 }}
          >
            {n}
          </span>
        ))}
      {id === "logic" && (
        <div className="flex size-full flex-col items-center justify-center gap-4">
          <div className="flex items-center gap-4">
            <Figure mask={0b0011} className="w-24" />
            <span className="t-display-lg-m">+</span>
            <Figure mask={0b1000} className="w-24" />
          </div>
          <Figure mask={0b1011} className="w-28" />
        </div>
      )}
      {id === "speed" && (
        <>
          <span className="absolute inset-[12%] rounded-full border-2 border-outline-variant" />
          <span className="absolute inset-[36%]">
            <Dots cells={[0, 4, 5]} lit />
          </span>
          {[
            [50, 12, [0, 4, 7]],
            [17, 69, [0, 4, 5]],
            [83, 69, [1, 4, 5]],
          ].map(([x, y, cells]) => (
            <span
              key={`${x}`}
              className="absolute size-1/4 -translate-1/2"
              style={{ left: `${x}%`, top: `${y}%` }}
            >
              <Dots cells={cells as number[]} />
            </span>
          ))}
        </>
      )}
    </div>
  );
}
