import { CaretRight, type Icon } from "@phosphor-icons/react";
import { cn } from "@study/ui";
import type { ReactNode } from "react";

/** Розділ списку: великий заголовок, сірий опис, рядки. Як екран налаштувань у Flutter. */
export function Section({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="t-headline px-page text-on-surface">{title}</h2>
      {description && <p className="t-preview px-page text-on-surface-variant">{description}</p>}
      <div className="flex flex-col pt-2">{children}</div>
    </section>
  );
}

/**
 * Рядок: контурна іконка, назва, сірий підпис, праворуч значення/статус і шеврон.
 * З `onClick` — кнопка на всю ширину (мін. 44px), без нього — звичайний рядок.
 */
export function Row({
  icon: Glyph,
  title,
  subtitle,
  value,
  chevron,
  onClick,
  trailing,
  disabled,
  emphasizeValue,
}: {
  icon?: Icon;
  title: ReactNode;
  subtitle?: ReactNode;
  value?: ReactNode;
  /** За замовчуванням шеврон є, коли є `onClick` і немає `trailing`. */
  chevron?: boolean;
  onClick?: () => void;
  trailing?: ReactNode;
  disabled?: boolean;
  /** Значення світле (наприклад «Додано»), інакше — сіре. */
  emphasizeValue?: boolean;
}) {
  const showChevron = chevron ?? (onClick !== undefined && trailing === undefined);
  const body = (
    <>
      {Glyph ? (
        <Glyph size={24} weight="light" className="shrink-0 text-on-surface" aria-hidden />
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-title text-on-surface">{title}</span>
        {subtitle && <span className="t-preview text-on-surface-variant">{subtitle}</span>}
      </span>
      {value !== undefined && value !== null && (
        <span
          className={cn(
            "t-title max-w-half shrink-0 text-right",
            emphasizeValue ? "text-on-surface" : "text-on-surface-muted",
          )}
        >
          {value}
        </span>
      )}
      {trailing}
      {showChevron && (
        <CaretRight size={18} className="shrink-0 text-on-surface-muted" aria-hidden />
      )}
    </>
  );
  const base = "flex min-h-11 w-full items-center gap-4 px-page py-3 text-left";
  if (!onClick) return <div className={base}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(base, "transition-state hover:bg-surface disabled:opacity-40")}
    >
      {body}
    </button>
  );
}

/** Візуальна пігулка перемикача (декоративна). */
function Pill({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-state",
        checked ? "bg-primary" : "border border-outline bg-bg",
      )}
    >
      <span
        className={cn(
          "size-6 rounded-full transition-state",
          checked ? "translate-x-6 bg-on-primary" : "bg-on-surface-muted",
        )}
      />
    </span>
  );
}

/** Окремий перемикач (role=switch) із зоною натиску не менше 44px. */
export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 min-w-14 shrink-0 items-center justify-center"
    >
      <Pill checked={checked} />
    </button>
  );
}

/** Рядок-перемикач: увесь рядок (≥44px) — одна кнопка role=switch, пігулка лише малює стан. */
export function SwitchRow({
  icon: Glyph,
  title,
  subtitle,
  checked,
  onChange,
}: {
  icon?: Icon;
  title: string;
  subtitle?: ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 w-full items-center gap-4 px-page py-3 text-left transition-state hover:bg-surface"
    >
      {Glyph ? (
        <Glyph size={24} weight="light" className="shrink-0 text-on-surface" aria-hidden />
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-title text-on-surface">{title}</span>
        {subtitle && <span className="t-preview text-on-surface-variant">{subtitle}</span>}
      </span>
      <Pill checked={checked} />
    </button>
  );
}
