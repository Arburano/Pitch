import { type ButtonHTMLAttributes, forwardRef } from "react";
import { cn } from "../cn";
import { Icon } from "./Icon";

export type ButtonVariant = "primary" | "accent" | "secondary" | "ghost" | "outline";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  icon?: string;
  /** Розтягнути на всю ширину контейнера. */
  block?: boolean;
}

export const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-on-primary hover:opacity-90",
  /** Основна дія додатка: дизеринговий градієнт в акцентному кольорі (docs/UI_LIBRARIES.md, Dither Kit). */
  accent: "dither-accent text-on-surface hover:brightness-110",
  secondary: "bg-surface-high text-on-surface hover:bg-surface-highest",
  ghost: "bg-transparent text-on-surface-variant hover:bg-surface-high hover:text-on-surface",
  outline:
    "border border-outline-variant bg-transparent text-on-surface hover:border-outline hover:bg-surface-high",
};

export const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-md px-4 h-9 touch:h-11 t-label-lg transition-state disabled:opacity-40 disabled:pointer-events-none";

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", icon, block, className, children, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonBase, buttonVariants[variant], block && "w-full", className)}
      {...rest}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: string;
  /** Обов'язковий підпис для доступності (і tooltip). */
  label: string;
  variant?: ButtonVariant;
  filled?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, variant = "ghost", filled, className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-9 touch:size-11 shrink-0 items-center justify-center rounded-md transition-state disabled:opacity-40",
        buttonVariants[variant],
        className,
      )}
      {...rest}
    >
      <Icon name={icon} filled={filled} />
    </button>
  );
});
