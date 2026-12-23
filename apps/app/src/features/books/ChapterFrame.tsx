import { cn, IconButton, ScreenShell, Skeleton } from "@study/ui";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useT } from "../../shared/i18n";
import { IconLink } from "../../shared/ui/ButtonLink";
import { MissingBook } from "./MissingBook";
import type { Chapter } from "./useChapter";

/** Спільна рамка переказу й розбору: назад до розділу, назва, стани завантаження. */
export function ChapterFrame({
  chapter,
  bookId,
  section,
  title,
  children,
}: {
  chapter: Chapter | "missing" | null;
  bookId: string;
  section: number;
  title: string;
  children: (chapter: Chapter) => ReactNode;
}) {
  const t = useT();
  if (chapter === "missing")
    return <MissingBook title={t("books.missing")} hint={t("books.noText")} />;
  return (
    <ScreenShell
      primaryMaxWidth="reading"
      header={{
        title,
        plain: true,
        large: true,
        back: (
          <IconLink
            to={`/library/${bookId}`}
            search={{ s: section }}
            icon="arrow_back"
            label={t("common.back")}
          />
        ),
      }}
      primary={
        chapter ? (
          <div className="flex flex-col gap-6 pb-6">
            <p className="t-body-lg text-on-surface-variant">{chapter.title}</p>
            {children(chapter)}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-40 w-full" />
          </div>
        )
      }
    />
  );
}

/** Думка з розділу: веде до свого абзацу, праворуч — додати в картки. */
export function GroundedRow({
  bookId,
  section,
  block,
  quote,
  lead,
  card,
  children,
}: {
  bookId: string;
  section: number;
  block: number;
  quote: string;
  /** Значок ліворуч (згадано чи ні). */
  lead?: ReactNode;
  card?: { added: boolean; onToggle: () => void };
  children: ReactNode;
}) {
  const t = useT();
  return (
    <li className="flex items-start gap-3">
      {lead}
      <Link
        to="/library/$bookId"
        params={{ bookId }}
        search={{ s: section, b: block }}
        className="-mx-3 flex min-w-0 flex-1 flex-col gap-1.5 rounded-md px-3 py-2 transition-state mouse:hover:bg-surface"
      >
        {children}
        <span className="line-clamp-1 font-(family-name:--ff-read) t-body-md text-on-surface-muted italic">
          {quote}…
        </span>
      </Link>
      {card && (
        <IconButton
          icon={card.added ? "check" : "add"}
          variant="secondary"
          className={cn("mt-1.5", card.added && "text-accent")}
          label={t(card.added ? "books.cardRemove" : "books.cardAdd")}
          aria-pressed={card.added}
          onClick={card.onToggle}
        />
      )}
    </li>
  );
}
