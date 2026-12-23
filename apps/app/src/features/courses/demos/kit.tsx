import { cn } from "@study/ui";
import { type ReactNode, useId } from "react";

/** Рамка інтерактиву: що тут можна зробити й саме поле. */
export function DemoFrame({
  title,
  children,
  note,
}: {
  title: string;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-4 rounded-lg bg-surface p-4.5">
      <h3 className="t-title-md">{title}</h3>
      {children}
      {note && <p className="t-body-md text-on-surface-variant">{note}</p>}
    </section>
  );
}

export function Range({
  label,
  value,
  text,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  /** Значення так, як його читають: «20 мА». */
  text: string;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="t-body-md text-on-surface-variant">
          {label}
        </label>
        <span className="shrink-0 t-title-md tabular-nums">{text}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={text}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-9 touch:h-11 w-full cursor-pointer accent-(--c-accent)"
      />
    </div>
  );
}

export function Pick<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; name: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      <span className="t-body-md text-on-surface-variant">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={o.id === value}
            onClick={() => onChange(o.id)}
            className={cn(
              "min-h-9 touch:min-h-11 rounded-full px-4 t-label-lg transition-state",
              o.id === value ? "bg-accent text-on-accent" : "bg-surface-high text-on-surface",
            )}
          >
            {o.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Велике число з підписом. */
export function Readout({ value, label }: { value: ReactNode; label: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="t-title-lg text-accent tabular-nums">{value}</span>
      <span className="t-body-md text-on-surface-variant">{label}</span>
    </div>
  );
}
