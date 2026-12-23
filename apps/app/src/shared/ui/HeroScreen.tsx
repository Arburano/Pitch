import { cn, useLayoutClass } from "@study/ui";
import type { ReactNode } from "react";
import books from "../../assets/art/dark-books.webp";
import brain from "../../assets/art/dark-brain.webp";
import courses from "../../assets/art/dark-courses.webp";
import song from "../../assets/art/dark-song.webp";

export const ART = { books, song, brain, courses } as const;
export type ArtName = keyof typeof ART;

/**
 * Головний екран розділу: предмет цього «світу» + аркуш із діями (design/study/v4).
 * compact — картинка вгорі тане в тло, аркуш знизу; решта — картинка ліворуч, вміст праворуч.
 */
export function HeroScreen({
  art,
  title,
  actions,
  children,
}: {
  art: ArtName;
  title: string;
  /** Кнопка в куті картинки на телефоні; ширше її місце — у бічній навігації. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const layout = useLayoutClass();
  if (layout === "compact") {
    return (
      <div className="relative flex min-h-[calc(100dvh-var(--shell-bottomnav-h)-var(--safe-bottom))] flex-col">
        {/* Картинка займає все місце над аркушем і заходить під його заокруглення. */}
        <div className="relative -mb-(--r-xl) min-h-[42dvh] flex-1">
          <img
            src={ART[art]}
            alt=""
            className="absolute inset-0 size-full object-cover mask-fade-b"
          />
          <header className="relative flex items-start gap-3 pt-[calc(18px+var(--safe-top))] pr-3 pl-5">
            <h1 className="min-w-0 flex-1 pt-1.5 t-display-lg-m">{title}</h1>
            {actions}
          </header>
        </div>
        <main className="relative flex flex-col gap-3.5 rounded-t-xl bg-bg px-5 pt-6 pb-5">
          {children}
        </main>
      </div>
    );
  }
  const wide = layout === "expanded";
  return (
    <div
      className={cn(
        "grid min-h-dvh",
        wide
          ? "grid-cols-[minmax(0,1fr)_minmax(420px,520px)]"
          : "grid-cols-[minmax(0,5fr)_minmax(0,6fr)]",
      )}
    >
      <div className="relative">
        <div className="sticky top-0 h-dvh overflow-hidden">
          <img
            src={ART[art]}
            alt=""
            className="absolute inset-0 size-full object-cover mask-fade-r"
          />
          <h1
            className={cn(
              "relative",
              wide ? "p-10 t-display-lg" : "pt-[calc(18px+var(--safe-top))] pl-6 t-display-lg-m",
            )}
          >
            {title}
          </h1>
        </div>
      </div>
      <main
        className={cn(
          "flex min-w-0 flex-col justify-center gap-3.5",
          wide ? "py-10 pr-12 pl-2" : "py-5 pr-[calc(20px+var(--safe-right))] pl-1 [&>*]:shrink-0",
        )}
      >
        {children}
      </main>
    </div>
  );
}
