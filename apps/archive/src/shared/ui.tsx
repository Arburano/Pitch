import { ArrowLeft, type Icon } from "@phosphor-icons/react";
import { cn } from "@study/ui";
import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Порожній стан: велика тонка іконка, заголовок і пояснення — ліворуч, як у Flutter. */
export function Empty({
  icon: Glyph,
  title,
  description,
  children,
}: {
  icon: Icon;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col justify-center gap-3 px-page py-12">
      <Glyph size={40} weight="light" className="text-on-surface-muted" aria-hidden />
      <h2 className="t-headline text-on-surface">{title}</h2>
      {description && <p className="t-preview text-on-surface-variant">{description}</p>}
      {children}
    </div>
  );
}

/** Кругла кнопка-іконка 44×44 з підказкою (вона ж мітка для скрінрідера). */
export function IconAction({
  icon: Glyph,
  label,
  className,
  ...rest
}: { icon: Icon; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cn(
        "flex size-11 items-center justify-center rounded-full text-on-surface transition-state hover:bg-surface-high",
        className,
      )}
      {...rest}
    >
      <Glyph size={24} aria-hidden />
    </button>
  );
}

/** Заголовок екрана: назва ліворуч, дії праворуч; з `onBack` — стрілка назад. */
export function ScreenTitle({
  title,
  actions,
  onBack,
  backLabel,
  size = "screen",
}: {
  title: ReactNode;
  actions?: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  size?: "screen" | "small";
}) {
  return (
    <header className="flex min-h-16 items-center gap-2 px-page pt-safe">
      {onBack && <IconAction icon={ArrowLeft} label={backLabel ?? ""} onClick={onBack} />}
      <h1
        className={cn(
          "min-w-0 flex-1 truncate text-on-surface",
          size === "screen" ? "t-screen" : "t-headline",
        )}
      >
        {title}
      </h1>
      {actions && <div className="flex items-center">{actions}</div>}
    </header>
  );
}
