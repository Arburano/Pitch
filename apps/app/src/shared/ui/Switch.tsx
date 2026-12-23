import { cn } from "@study/ui";
import type { ReactNode } from "react";

/** Рядок-перемикач: увесь рядок натискається. */
export function SwitchRow({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-14 w-full items-center gap-4 py-2 text-left"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="t-title-md">{label}</span>
        {hint && <span className="t-body-md text-on-surface-variant">{hint}</span>}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "flex h-8 w-13 shrink-0 items-center rounded-full p-1 transition-state",
          checked ? "justify-end bg-accent" : "justify-start bg-surface-highest",
        )}
      >
        <span className={cn("size-6 rounded-full", checked ? "bg-on-accent" : "bg-on-surface")} />
      </span>
    </button>
  );
}
