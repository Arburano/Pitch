// Каркас екранів Sport (design/sport/v2): студія з фігурою і світлий аркуш із діями.
// compact — аркуш під фігурою; landscape/medium — поруч навпіл; expanded — панель праворуч.

import { cn, IconButton, type ScreenHeaderProps, useLayoutClass, useShell } from "@study/ui";
import { type ReactNode, useEffect } from "react";

function useImmersive(on: boolean) {
  const { setNavHidden } = useShell();
  useEffect(() => {
    setNavHidden(on);
    return () => setNavHidden(false);
  }, [on, setNavHidden]);
}

/** Новий екран відкривається згори, а не там, де був прогорнутий попередній. */
export function useTop() {
  useEffect(() => {
    globalThis.scrollTo?.(0, 0);
  }, []);
}

/** Кругла кнопка поверх студії. */
export function RoundButton({
  icon,
  label,
  onClick,
  solid,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  solid?: boolean;
}) {
  return (
    <IconButton
      icon={icon}
      label={label}
      onClick={onClick}
      className={cn(
        "size-11! rounded-full!",
        solid
          ? "bg-on-surface! text-ink! hover:opacity-90"
          : "bg-glass! text-on-surface! hover:brightness-125",
      )}
    />
  );
}

/** Перемикач розділів: на студії напівпрозорий, на гіпсі — сірий із білою пігулкою. */
export function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
  onPlaster,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  onPlaster?: boolean;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("flex rounded-xl p-1", onPlaster ? "bg-surface-high" : "bg-glass", className)}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "min-h-9 touch:min-h-11 flex-1 rounded-lg px-3 whitespace-nowrap transition-state",
              on
                ? cn("t-label-lg", onPlaster ? "bg-surface-lowest" : "bg-on-surface text-ink")
                : cn("t-body-md", onPlaster ? "text-on-surface" : "text-on-surface-variant"),
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export interface StudioScreenProps {
  title: ReactNode;
  sub?: ReactNode;
  back?: ReactNode;
  actions?: ReactNode;
  /** Рядок над назвою (перемикач розділів). */
  tabs?: ReactNode;
  /** Фігура: займає вільне місце студії. */
  stage?: ReactNode;
  /** Висота фігури на телефоні вертикально. */
  stageClass?: string;
  /** Вміст на темному (список днів, бібліотека), гортається разом зі сторінкою. */
  dark?: ReactNode;
  /** Світлий аркуш. */
  sheet?: ReactNode;
  immersive?: boolean;
  /** Назва під фігурою (сесія, картка): шапка лишає тільки кнопки. */
  titleBelow?: boolean;
  /** Між «назад» і діями, коли назва під фігурою. */
  center?: ReactNode;
  busy?: boolean;
}

export function StudioScreen(p: StudioScreenProps) {
  const layout = useLayoutClass();
  const compact = layout === "compact";
  const wide = layout === "expanded";
  useImmersive(Boolean(p.immersive) && compact);
  const below = Boolean(p.titleBelow) && !wide;

  // Телефон: підпис на всю ширину під назвою й кнопками.
  const stacked = compact && !below;
  const subline = p.sub && <p className="t-body-md mt-1 text-on-surface-variant">{p.sub}</p>;
  const heading = (
    <div className="min-w-0 flex-1">
      <h1
        className={cn(
          "break-words",
          wide ? "t-display-lg" : compact && !below ? "t-display-lg-m" : "t-headline-lg",
        )}
      >
        {p.title}
      </h1>
      {!stacked && subline}
    </div>
  );
  const header = (
    <header
      className={cn(
        "z-10 flex shrink-0 flex-col gap-4",
        compact
          ? "px-5 pt-[calc(20px+var(--safe-top))]"
          : wide
            ? "px-8 pt-8"
            : "px-5 pt-[calc(var(--s-4)+var(--safe-top))]",
      )}
    >
      {!wide && p.tabs}
      <div className="flex items-start gap-3">
        {p.back && <div className="shrink-0">{p.back}</div>}
        {below ? (
          <div className="flex min-h-11 flex-1 items-center justify-center">{p.center}</div>
        ) : (
          heading
        )}
        {wide && p.tabs && <div className="mt-2 shrink-0">{p.tabs}</div>}
        {p.actions && <div className="flex shrink-0 gap-2">{p.actions}</div>}
      </div>
      {stacked && subline && <div className="-mt-4">{subline}</div>}
    </header>
  );
  const under = below && <div className="z-10 shrink-0 px-5 pb-4">{heading}</div>;
  const sheet = p.sheet && (
    <section
      aria-busy={p.busy || undefined}
      className={cn(
        "plaster relative z-10 flex min-w-0 flex-col",
        compact
          ? "flex-1 rounded-t-sheet px-5 pt-5 pb-[calc(20px+var(--safe-bottom))]"
          : wide
            ? "min-h-dvh px-8 py-8"
            : "min-h-dvh py-5 pr-[calc(20px+var(--safe-right))] pl-5",
        !compact && p.dark ? "sticky top-0 h-dvh overflow-y-auto" : "",
      )}
    >
      {p.sheet}
    </section>
  );

  if (compact) {
    return (
      <main className="flex flex-1 flex-col">
        {header}
        {p.stage && (
          <div className={cn("relative shrink-0", p.stageClass ?? "h-[46dvh]")}>{p.stage}</div>
        )}
        {under}
        {p.dark && <div className="flex flex-1 flex-col px-5 pt-5 pb-5">{p.dark}</div>}
        {sheet}
      </main>
    );
  }
  return (
    <main
      className={cn(
        "grid flex-1 items-start",
        Boolean(sheet) &&
          (wide
            ? "grid-cols-[minmax(0,1fr)_var(--sp-panel)]"
            : "grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"),
      )}
    >
      <div className={cn("flex min-w-0 flex-col", p.dark ? "min-h-dvh" : "sticky top-0 h-dvh")}>
        {header}
        {p.stage && (
          <div className={cn("relative min-h-0", p.dark ? "h-[44dvh] shrink-0" : "flex-1")}>
            {p.stage}
          </div>
        )}
        {under}
        {p.dark && (
          <div className={cn("flex flex-col pb-8", wide ? "px-8 pt-6" : "px-5 pt-4")}>{p.dark}</div>
        )}
      </div>
      {sheet}
    </main>
  );
}

/** Екран без фігури (форми, налаштування, імпорт): назва на студії, усе інше — на аркуші. */
export function SheetScreen({
  header,
  primary,
  tertiary,
  immersive,
}: {
  header: ScreenHeaderProps;
  primary: ReactNode;
  tertiary?: ReactNode;
  immersive?: boolean;
}) {
  const layout = useLayoutClass();
  const compact = layout === "compact";
  useImmersive(Boolean(immersive) && compact);
  return (
    <main className="flex flex-1 flex-col">
      <header
        className={cn(
          "flex shrink-0 items-center gap-3 px-5 pb-4",
          layout === "expanded" ? "px-8 pt-8 pb-6" : "pt-[calc(var(--s-4)+var(--safe-top))]",
        )}
      >
        {header.back && <div className="-ml-2 shrink-0">{header.back}</div>}
        <div className="min-w-0 flex-1">
          <h1
            className={cn(
              "break-words",
              layout === "expanded"
                ? "t-display-lg"
                : compact && header.large
                  ? "t-display-lg-m"
                  : "t-headline-lg",
            )}
          >
            {header.title}
          </h1>
          {header.meta && <p className="t-body-md mt-0.5 text-on-surface-variant">{header.meta}</p>}
        </div>
        {header.actions && <div className="flex shrink-0 items-center gap-2">{header.actions}</div>}
      </header>
      <div
        className={cn(
          "plaster flex-1 rounded-t-sheet",
          layout === "expanded" ? "px-8 py-8" : "px-5 py-5",
          layout === "compact-landscape" && "pr-[calc(20px+var(--safe-right))]",
          !compact &&
            Boolean(tertiary) &&
            (layout === "expanded"
              ? "grid grid-cols-[minmax(0,1fr)_var(--sp-panel)] items-start gap-10"
              : "grid grid-cols-2 items-start gap-6"),
        )}
      >
        <div className="min-w-0">{primary}</div>
        {tertiary && <aside className="min-w-0 max-sm:mt-6">{tertiary}</aside>}
      </div>
    </main>
  );
}

/** Рядок аркуша: назва з підписом і велике число праворуч. */
export function Line({
  title,
  sub,
  value,
  lead,
  href,
  onClick,
  tone,
}: {
  title: ReactNode;
  sub?: ReactNode;
  value?: ReactNode;
  lead?: ReactNode;
  href?: string;
  onClick?: () => void;
  tone?: "load";
}) {
  const cls = cn(
    "flex min-h-14 w-full items-center gap-3 py-2.5 text-left",
    (href || onClick) && "transition-state hover:opacity-70",
  );
  const body = (
    <>
      {lead}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-title-md">{title}</span>
        {sub && <span className="t-body-md text-on-surface-variant">{sub}</span>}
      </span>
      {value !== undefined && value !== null && (
        <span
          className={cn(
            "t-sp-num shrink-0 text-right tabular-nums",
            tone === "load" && "text-accent",
          )}
        >
          {value}
        </span>
      )}
    </>
  );
  return (
    <li className="border-b border-outline-variant last:border-b-0">
      {href ? (
        <a href={href} className={cls}>
          {body}
        </a>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={cls}>
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}
