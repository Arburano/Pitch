import { cn, Icon } from "@study/ui";
import type { ReactNode } from "react";

/**
 * Розділ налаштувань у стилі Archive (docs/finance/SCREENS.md §11): великий заголовок, сірий
 * опис, рядки без рамок.
 */
export function SettingsSection({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="t-headline-md px-4 pt-4 text-on-surface">{title}</h2>
      {description && <p className="t-body-md px-4 text-on-surface-variant">{description}</p>}
      <div className="flex flex-col pt-1">{children}</div>
    </section>
  );
}

/**
 * Рядок: контурна іконка, назва, сірий підпис, праворуч значення й шеврон.
 * З `href` — посилання, з `onClick` — кнопка (мін. 44px), інакше — звичайний рядок.
 */
export function Row({
  icon,
  title,
  subtitle,
  value,
  href,
  onClick,
  trailing,
  active,
  danger,
  disabled,
  chevron,
}: {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  value?: ReactNode;
  href?: string;
  onClick?: () => void;
  trailing?: ReactNode;
  /** Обраний розділ (expanded: список | деталі). */
  active?: boolean;
  /** Підпис — колір помилки. */
  danger?: boolean;
  disabled?: boolean;
  chevron?: boolean;
}) {
  const showChevron = chevron ?? ((href !== undefined || onClick !== undefined) && !trailing);
  const body = (
    <>
      {typeof icon === "string" ? <Icon name={icon} size={24} className="text-on-surface" /> : icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-title-md text-on-surface">{title}</span>
        {subtitle && (
          <span className={cn("t-body-md", danger ? "text-danger" : "text-on-surface-variant")}>
            {subtitle}
          </span>
        )}
      </span>
      {value !== undefined && value !== null && (
        <span className="t-title-md max-w-[50%] shrink-0 truncate text-right text-on-surface-muted tabular-nums">
          {value}
        </span>
      )}
      {trailing}
      {showChevron && <Icon name="chevron_right" size={18} className="text-on-surface-muted" />}
    </>
  );
  const base = cn(
    "flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left",
    active && "bg-surface-high",
  );
  if (href !== undefined) {
    return (
      <a
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(base, "transition-state hover:bg-surface")}
      >
        {body}
      </a>
    );
  }
  if (onClick) {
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
  return <div className={base}>{body}</div>;
}

/** Рядок-перемикач: увесь рядок (≥44px) — одна кнопка role=switch, пігулка лише малює стан. */
export function SwitchRow({
  icon,
  title,
  subtitle,
  checked,
  onChange,
  disabled,
}: {
  icon?: string;
  title: string;
  subtitle?: ReactNode;
  checked: boolean;
  onChange(next: boolean): void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left transition-state hover:bg-surface disabled:opacity-40"
    >
      {icon && <Icon name={icon} size={24} className="text-on-surface" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-title-md text-on-surface">{title}</span>
        {subtitle && <span className="t-body-md text-on-surface-variant">{subtitle}</span>}
      </span>
      <span
        aria-hidden
        className={cn(
          "flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-state",
          checked ? "bg-accent" : "border border-outline bg-bg",
        )}
      >
        <span
          className={cn(
            "size-6 rounded-full transition-state",
            checked ? "translate-x-6 bg-on-accent" : "bg-on-surface-muted",
          )}
        />
      </span>
    </button>
  );
}
