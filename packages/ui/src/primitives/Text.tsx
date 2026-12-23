import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../cn";

/** Технічні метадані: PT Mono 11px UPPERCASE (`09:00 · COMPLETED`, `B1 · OXFORD 3000`). */
export function MetaLabel({
  className,
  strong,
  ...rest
}: HTMLAttributes<HTMLSpanElement> & { strong?: boolean }) {
  return (
    <span
      className={cn(
        "t-label-sm",
        strong ? "text-on-surface" : "text-on-surface-variant",
        className,
      )}
      {...rest}
    />
  );
}

/** Заголовок секції всередині екрана («СТАН НАВЧАННЯ · ЩО ВИВЧАЛИ»). */
export function SectionHeader({
  title,
  aside,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", className)}>
      <MetaLabel>{title}</MetaLabel>
      {aside && <MetaLabel strong>{aside}</MetaLabel>}
    </div>
  );
}

/** Підказка клавіші. Ховається на сенсорних пристроях. */
export function Keycap({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      // Підказка для очей: у назві кнопки клавіша зайва.
      aria-hidden="true"
      className={cn(
        "touch:hidden inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-outline-variant bg-surface-high px-1 t-label-sm normal-case text-on-surface-variant",
        className,
      )}
    >
      {children}
    </span>
  );
}
