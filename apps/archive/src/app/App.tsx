import { AppShell, LayoutProvider, type NavItem, type NavLinkProps } from "@study/ui";
import { InboxScreen } from "../features/inbox/InboxScreen";
import { I18nProvider, useT } from "../i18n";

function Link({ to, children, ...rest }: NavLinkProps) {
  return (
    <a href={`#${to}`} {...rest}>
      {children}
    </a>
  );
}

function Shell() {
  const t = useT();
  const items: NavItem[] = [
    { id: "inbox", to: "/", icon: "inbox", label: t("nav.inbox"), active: true },
  ];
  return (
    <AppShell
      brand={
        <span className="flex items-center gap-2">
          <img src="/favicon.svg" alt="" className="size-7" />
          {t("app.name")}
        </span>
      }
      items={items}
      navLabel={t("nav.label")}
      LinkComponent={Link}
    >
      <InboxScreen />
    </AppShell>
  );
}

export function App() {
  return (
    <I18nProvider>
      <LayoutProvider>
        <Shell />
      </LayoutProvider>
    </I18nProvider>
  );
}
