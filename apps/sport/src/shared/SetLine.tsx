import { cn, Icon } from "@study/ui";
import type { ReactNode } from "react";

export interface SetLineProps {
  /** «Р» (розминка), «1», «↓» (дроп). */
  label: ReactNode;
  /** «80 × 8» минулого разу; undefined — колонки немає. */
  prev?: string | null;
  load: string;
  reps: string;
  rir: string;
  done: boolean;
  /** Поточний рядок (контур акценту, значення в полях). */
  current?: boolean;
  warmup?: boolean;
  drop?: boolean;
  /** Рекорд цього підходу. */
  pr?: boolean;
  /** Тап по рядку (вибрати / редагувати). */
  onSelect?: () => void;
  selectLabel?: string;
  /** Тап по ✓ (записати). */
  onCheck?: () => void;
  checkLabel?: string;
  /** Запис не вдався — «Повторити». */
  failed?: boolean;
  dense?: boolean;
}

const COLS = "grid-cols-[1.5rem_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]";
const COLS_PREV = "grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]";

/** Рядок підходу: № · минулого · кг · повт · RIR · ✓ (таблиця сесії й минулого тренування). */
export function SetLine(p: SetLineProps) {
  const cell = (v: string, boxed: boolean) => (
    <span
      className={cn(
        "flex h-10 items-center justify-center rounded-md t-title-md tabular-nums",
        boxed && "bg-surface-highest",
        p.warmup && !boxed && "text-on-surface-variant",
      )}
    >
      {v}
    </span>
  );
  const boxed = Boolean(p.current) || (!p.done && !p.warmup);
  const body = (
    <>
      <span
        className={cn(
          "t-label-lg flex items-center justify-center tabular-nums",
          p.drop ? "text-accent" : "text-on-surface-variant",
        )}
      >
        {p.label}
      </span>
      {p.prev !== undefined && (
        <span className="t-body-md truncate text-on-surface-muted tabular-nums">
          {p.prev ?? ""}
        </span>
      )}
      {cell(p.load, boxed && !p.done)}
      {cell(p.reps, boxed && !p.done)}
      {cell(p.rir, boxed && !p.done)}
    </>
  );
  const grid = cn(
    "grid min-w-0 flex-1 items-center gap-2 text-left",
    p.prev !== undefined ? COLS_PREV : COLS,
  );
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-lg px-2",
        p.dense ? "min-h-12 py-1" : "min-h-(--sp-set-row-h) py-1",
        p.done && !p.current ? "bg-surface" : "",
        p.current && "outline-2 outline-accent -outline-offset-2",
      )}
    >
      {p.onSelect ? (
        <button type="button" aria-label={p.selectLabel} onClick={p.onSelect} className={grid}>
          {body}
        </button>
      ) : (
        <div className={grid}>{body}</div>
      )}
      {p.failed ? (
        <button
          type="button"
          onClick={p.onCheck}
          aria-label={p.checkLabel}
          className="flex size-11 items-center justify-center rounded-md bg-danger text-on-accent"
        >
          <Icon name="refresh" />
        </button>
      ) : p.done ? (
        <span className="relative flex size-11 items-center justify-center rounded-md bg-accent text-on-accent">
          <Icon name="check" />
          {p.pr && (
            <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-on-surface text-bg">
              <Icon name="trophy" filled size={16} />
            </span>
          )}
        </span>
      ) : p.onCheck ? (
        <button
          type="button"
          onClick={p.onCheck}
          aria-label={p.checkLabel}
          className="flex size-11 items-center justify-center rounded-md bg-surface-highest text-on-surface-variant transition-state hover:text-on-surface"
        >
          <Icon name="check" />
        </button>
      ) : (
        <span className="flex size-11 items-center justify-center rounded-md bg-surface-high text-on-surface-muted">
          <Icon name="check" />
        </span>
      )}
    </div>
  );
}

/** Шапка таблиці підходів. */
export function SetHeader({
  withPrev,
  labels,
}: {
  withPrev: boolean;
  labels: { n: string; prev: string; load: string; reps: string; rir: string };
}) {
  return (
    <div aria-hidden className="t-label-sm flex gap-2 px-2 text-on-surface-muted">
      <div className={cn("grid min-w-0 flex-1 gap-2", withPrev ? COLS_PREV : COLS)}>
        <span className="text-center">{labels.n}</span>
        {withPrev && <span>{labels.prev}</span>}
        <span className="text-center">{labels.load}</span>
        <span className="text-center">{labels.reps}</span>
        <span className="text-center">{labels.rir}</span>
      </div>
      <span className="w-11 shrink-0" />
    </div>
  );
}
