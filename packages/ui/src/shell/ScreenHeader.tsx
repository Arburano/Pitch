import type { ReactNode } from "react";
import { cn } from "../cn";
import { useLayoutClass } from "../layout/LayoutProvider";
import { MetaLabel } from "../primitives/Text";

export interface ScreenHeaderProps {
  title?: ReactNode;
  /** Власний заголовок замість `<h1>` (наприклад, два вигляди одного розділу поруч). */
  heading?: ReactNode;
  /** Без лінії знизу, метадані — під назвою в усіх режимах. */
  plain?: boolean;
  meta?: ReactNode;
  /** Кнопка «назад» (IconButton), рендериться зліва на телефоні та планшеті. */
  back?: ReactNode;
  /** Дії справа. На compact показуйте не більше однієї. */
  actions?: ReactNode;
  /** Великий заголовок (головні екрани розділів) на телефоні. */
  large?: boolean;
  /** Рядок вкладок під заголовком (TabNav) — розділи сторінки. */
  tabs?: ReactNode;
}

export function ScreenHeader({ tabs, ...props }: ScreenHeaderProps) {
  if (!tabs) return <HeaderBar {...props} bordered={!props.plain} />;
  return (
    <div className="shrink-0 border-b border-outline-variant bg-bg">
      <HeaderBar {...props} bordered={false} />
      {tabs}
    </div>
  );
}

function HeaderBar({
  title,
  heading,
  plain,
  meta,
  back,
  actions,
  large,
  bordered,
}: Omit<ScreenHeaderProps, "tabs"> & { bordered: boolean }) {
  const layout = useLayoutClass();

  if (layout === "expanded") {
    return (
      <header
        className={cn(
          "flex min-h-(--shell-topbar-h) shrink-0 items-center gap-4 px-6 py-3 pt-[calc(var(--s-3)+var(--safe-top))]",
          bordered && "border-b border-outline-variant",
        )}
      >
        {back}
        <div
          className={cn(
            "flex min-w-0 flex-1",
            plain ? "flex-col" : "flex-wrap items-baseline gap-x-4 gap-y-1",
          )}
        >
          {heading ?? <h1 className="truncate t-headline-lg">{title}</h1>}
          {meta && <MetaLabel>{meta}</MetaLabel>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
    );
  }

  const compactLarge = large && layout === "compact";
  return (
    <header
      className={cn(
        "flex shrink-0 items-center gap-2 bg-bg pt-safe",
        bordered && "border-b border-outline-variant",
        layout === "compact" ? "px-4" : "px-6",
        compactLarge
          ? "min-h-20 py-3"
          : layout === "compact-landscape"
            ? "min-h-12"
            : "min-h-(--shell-topbar-h-compact)",
      )}
    >
      {back && <div className="-ml-2">{back}</div>}
      <div className="flex min-w-0 flex-1 flex-col">
        {heading ?? (
          <h1
            className={cn(
              "truncate",
              compactLarge || (large && plain) ? "t-display-lg-m" : "t-title-md",
            )}
          >
            {title}
          </h1>
        )}
        {meta && <MetaLabel className="truncate">{meta}</MetaLabel>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
