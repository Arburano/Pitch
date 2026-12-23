import { type ComponentType, type ReactNode, useMemo, useState } from "react";
import { cn } from "../cn";
import { useLayoutClass } from "../layout/LayoutProvider";
import { Icon } from "../primitives/Icon";
import { ShellContext } from "./ShellContext";

export interface NavItem {
  id: string;
  to: string;
  label: string;
  icon: string;
  active: boolean;
  /** Лічильник праворуч у сайдбарі (`142`, `B1`, `52%`). */
  badge?: string;
}

export interface NavLinkProps {
  to: string;
  className?: string;
  children: ReactNode;
  "aria-current"?: "page";
  "aria-label"?: string;
  title?: string;
}

export interface AppShellProps {
  brand: ReactNode;
  /** Короткий бейдж біля бренду в сайдбарі (`HUB`, `B1`, `LAB`). */
  brandBadge?: string;
  items: NavItem[];
  /** Пункти внизу (налаштування). */
  footerItems?: NavItem[];
  /** Блок унизу сайдбару (напр. «Ціль дня»). */
  sidebarFooter?: ReactNode;
  navLabel: string;
  /** Адаптер посилання роутера, щоб ui не залежав від TanStack Router. */
  LinkComponent: ComponentType<NavLinkProps>;
  children: ReactNode;
}

/**
 * Глобальна навігація під layout-клас:
 * expanded → сайдбар 260px · medium → rail з підписами · compact-landscape → rail з іконок · compact → bottom nav.
 */
export function AppShell(props: AppShellProps) {
  const layout = useLayoutClass();
  const [sidebarSlot, setSidebarSlot] = useState<HTMLElement | null>(null);
  const [navHidden, setNavHidden] = useState(false);
  const ctx = useMemo(() => ({ sidebarSlot, setNavHidden }), [sidebarSlot]);

  const showNav = !navHidden;
  return (
    <ShellContext.Provider value={ctx}>
      <div data-shell="root" className="flex min-h-dvh bg-bg text-on-surface">
        {showNav && layout === "expanded" && <Sidebar {...props} slotRef={setSidebarSlot} />}
        {showNav && (layout === "medium" || layout === "compact-landscape") && (
          <Rail {...props} withLabels={layout === "medium"} />
        )}
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col",
            showNav &&
              layout === "compact" &&
              "pb-[calc(var(--shell-bottomnav-h)+var(--safe-bottom))]",
          )}
        >
          {props.children}
        </div>
        {showNav && layout === "compact" && <BottomNav {...props} />}
      </div>
    </ShellContext.Provider>
  );
}

function Sidebar({
  brand,
  brandBadge,
  items,
  footerItems,
  sidebarFooter,
  navLabel,
  LinkComponent,
  slotRef,
}: AppShellProps & { slotRef: (el: HTMLElement | null) => void }) {
  return (
    <aside
      data-shell="sidebar"
      className="sticky top-0 flex h-dvh w-(--shell-sidebar-w) shrink-0 flex-col border-r border-outline-variant bg-surface-low pt-safe pl-safe"
    >
      <div className="flex items-center justify-between px-6 pt-6 pb-5">
        <span className="t-headline-md">{brand}</span>
        {brandBadge && <span className="t-label-sm text-on-surface-variant">{brandBadge}</span>}
      </div>
      <nav aria-label={navLabel} className="flex flex-col gap-1 px-4">
        {items.map((item) => (
          <SidebarLink key={item.id} item={item} LinkComponent={LinkComponent} />
        ))}
      </nav>
      <div className="mx-4 my-5 border-t border-outline-variant" />
      {/* Сюди ScreenShell портить контекстний блок екрана */}
      <div ref={slotRef} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6" />
      <div className="flex flex-col gap-4 border-t border-outline-variant px-4 py-4 pb-[calc(var(--s-4)+var(--safe-bottom))]">
        {sidebarFooter && <div className="px-2">{sidebarFooter}</div>}
        {footerItems?.map((item) => (
          <SidebarLink key={item.id} item={item} LinkComponent={LinkComponent} />
        ))}
      </div>
    </aside>
  );
}

function SidebarLink({
  item,
  LinkComponent,
}: {
  item: NavItem;
  LinkComponent: ComponentType<NavLinkProps>;
}) {
  return (
    <LinkComponent
      to={item.to}
      aria-current={item.active ? "page" : undefined}
      className={cn(
        "flex h-9 items-center gap-3 rounded-md px-2 t-label-lg transition-state",
        item.active
          ? "bg-surface-high text-on-surface"
          : "text-on-surface-variant hover:bg-surface-high hover:text-on-surface",
      )}
    >
      <Icon name={item.icon} filled={item.active} size={18} />
      <span className="flex-1 truncate">{item.label}</span>
      {item.badge && <span className="t-label-sm normal-case tabular-nums">{item.badge}</span>}
    </LinkComponent>
  );
}

function Rail({
  items,
  footerItems,
  navLabel,
  LinkComponent,
  withLabels,
}: AppShellProps & { withLabels: boolean }) {
  const renderItem = (item: NavItem) => (
    <LinkComponent
      key={item.id}
      to={item.to}
      aria-current={item.active ? "page" : undefined}
      aria-label={withLabels ? undefined : item.label}
      title={item.label}
      className={cn(
        "flex w-full flex-col items-center gap-1 rounded-md py-2 transition-state",
        item.active ? "text-on-surface" : "text-on-surface-variant hover:text-on-surface",
      )}
    >
      <span
        className={cn(
          "flex h-8 w-12 items-center justify-center rounded-full transition-state",
          item.active && "bg-surface-high",
        )}
      >
        <Icon name={item.icon} filled={item.active} />
      </span>
      {withLabels && <span className="t-label-sm text-[10px]">{item.label}</span>}
    </LinkComponent>
  );
  return (
    <nav
      data-shell="rail"
      aria-label={navLabel}
      className={cn(
        "sticky top-0 flex h-dvh shrink-0 flex-col items-center gap-1 border-r border-outline-variant bg-surface-low px-2 pt-[calc(var(--s-4)+var(--safe-top))] pb-[calc(var(--s-4)+var(--safe-bottom))] pl-[calc(var(--s-2)+var(--safe-left))]",
        withLabels
          ? "w-[calc(88px+var(--safe-left))]"
          : "w-[calc(var(--shell-rail-w)+var(--safe-left))]",
      )}
    >
      {items.map(renderItem)}
      <div className="flex-1" />
      {footerItems?.map(renderItem)}
    </nav>
  );
}

function BottomNav({ items, navLabel, LinkComponent }: AppShellProps) {
  return (
    <nav
      data-shell="bottomnav"
      aria-label={navLabel}
      className="fixed inset-x-0 bottom-0 z-20 flex border-t border-outline-variant bg-surface-low pb-safe"
    >
      {items.map((item) => (
        <LinkComponent
          key={item.id}
          to={item.to}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "flex h-(--shell-bottomnav-h) flex-1 flex-col items-center justify-center gap-1 transition-state",
            item.active ? "text-on-surface" : "text-on-surface-variant",
          )}
        >
          <span
            className={cn(
              "flex h-7 w-14 items-center justify-center rounded-full transition-state",
              item.active && "bg-surface-high",
            )}
          >
            <Icon name={item.icon} filled={item.active} />
          </span>
          <span className="t-label-sm text-[10px]">{item.label}</span>
        </LinkComponent>
      ))}
    </nav>
  );
}
