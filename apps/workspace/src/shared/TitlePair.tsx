import { Fragment } from "react";

/** Два вигляди одного розділу в шапці: відкритий — великою назвою, інший — тихим посиланням. */
export function TitlePair({
  label,
  items,
}: {
  label: string;
  items: { title: string; href: string; current: boolean }[];
}) {
  return (
    <nav aria-label={label} className="flex min-w-0 items-baseline gap-3.5">
      {items.map((x) => (
        <Fragment key={x.href}>
          {x.current ? (
            <h1 className="t-screen shrink-0" aria-current="page">
              {x.title}
            </h1>
          ) : (
            <a
              href={x.href}
              className="t-pair flex min-h-11 min-w-0 items-center truncate text-on-surface-muted transition-state hover:text-on-surface"
            >
              {x.title}
            </a>
          )}
        </Fragment>
      ))}
    </nav>
  );
}
