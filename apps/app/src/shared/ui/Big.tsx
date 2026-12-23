import { cn, Icon } from "@study/ui";
import { Link } from "@tanstack/react-router";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ART, type ArtName } from "./HeroScreen";

export const bigBase =
  "inline-flex min-h-(--st-btn) items-center justify-center gap-2 rounded-btn px-5 py-3 text-center t-label-lg transition-state disabled:opacity-40";
const tones = {
  accent: "bg-accent text-on-accent mouse:hover:brightness-110",
  quiet: "bg-surface-high text-on-surface mouse:hover:bg-surface-highest",
} as const;
type Tone = keyof typeof tones;

/** Головна дія екрана: одна залита кнопка акцентом. */
export function BigButton({
  tone = "accent",
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; icon?: string }) {
  return (
    <button type="button" className={cn(bigBase, tones[tone], className)} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function BigLink({
  to,
  search,
  tone = "accent",
  icon,
  className,
  children,
}: {
  to: string;
  /** Параметри адреси (розділ книги). */
  search?: Record<string, unknown>;
  tone?: Tone;
  icon?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link to={to} search={search as never} className={cn(bigBase, tones[tone], className)}>
      {icon && <Icon name={icon} />}
      {children}
    </Link>
  );
}

const TILE_TINT = {
  books: "linear-gradient(transparent 40%, var(--c-tile-blue))",
  song: "linear-gradient(transparent 40%, var(--c-tile-red))",
  brain: "linear-gradient(transparent 40%, var(--c-tile-yellow))",
  courses: "linear-gradient(transparent 40%, var(--c-tile-green))",
} as const;

/** Плитка з предметом іншого розділу: веде туди. */
export function ArtTile({
  to,
  art,
  short,
  children,
}: {
  to: string;
  art: ArtName;
  /** Нижча плитка на всю ширину. */
  short?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={cn(
        "flex flex-col justify-end rounded-tile bg-cover bg-center p-4 t-title-md",
        short ? "min-h-24" : "min-h-32 landscape:min-h-24",
      )}
      style={{ backgroundImage: `${TILE_TINT[art]}, url(${ART[art]})` }}
    >
      {children}
    </Link>
  );
}

/** Плитка з числом. */
export function StatLink({ to, value, label }: { to: string; value: ReactNode; label: ReactNode }) {
  return (
    <Link
      to={to}
      className="flex min-h-32 flex-col justify-between gap-2 rounded-tile bg-surface p-4 transition-state mouse:hover:bg-surface-high landscape:min-h-24"
    >
      <span className="t-stat text-accent">{value}</span>
      <span className="t-body-md">{label}</span>
    </Link>
  );
}

/** Рядок-посилання: назва ліворуч, коротке значення праворуч. */
export function RowLink({
  to,
  title,
  aside,
  icon,
}: {
  to: string;
  title: ReactNode;
  aside?: ReactNode;
  icon?: string;
}) {
  return (
    <Link
      to={to}
      className="flex min-h-14 items-center gap-3 rounded-btn bg-surface px-4.5 py-3 transition-state mouse:hover:bg-surface-high"
    >
      {icon && <Icon name={icon} className="text-accent" />}
      <span className="min-w-0 flex-1 t-title-md">{title}</span>
      {aside && (
        <span className="shrink-0 t-body-md text-on-surface-variant tabular-nums">{aside}</span>
      )}
    </Link>
  );
}
