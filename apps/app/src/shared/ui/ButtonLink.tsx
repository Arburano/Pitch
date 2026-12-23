import { type ButtonVariant, buttonBase, buttonVariants, cn, Icon } from "@study/ui";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

/** Посилання, що виглядає як Button з @study/ui. */
export function ButtonLink({
  to,
  variant = "secondary",
  icon,
  children,
  className,
}: {
  to: string;
  variant?: ButtonVariant;
  icon?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link to={to} className={cn(buttonBase, buttonVariants[variant], className)}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </Link>
  );
}

/** Квадратне посилання-іконка (як IconButton). */
export function IconLink({
  to,
  search,
  icon,
  label,
}: {
  to: string;
  search?: Record<string, unknown>;
  icon: string;
  label: string;
}) {
  return (
    <Link
      to={to}
      search={search as never}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-9 touch:size-11 shrink-0 items-center justify-center rounded-md transition-state",
        buttonVariants.ghost,
      )}
    >
      <Icon name={icon} />
    </Link>
  );
}
