import { type Cue, formatTimecode } from "@study/core";
import { cn } from "@study/ui";
import { memo, useEffect, useRef } from "react";
import { useT } from "../i18n";

/** Усі репліки поруч із відео (ПК): поточна тримається в полі зору, клік — перейти до неї. */
export const CueList = memo(function CueList({
  cues,
  current,
  offsetMs = 0,
  onPick,
  lang = "en",
  title,
}: {
  cues: readonly Cue[];
  current: number;
  offsetMs?: number;
  onPick: (cue: Cue) => void;
  lang?: string;
  title?: string;
}) {
  const t = useT();
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const row = list.current?.children[current] as HTMLElement | undefined;
    if (!row || !list.current) return;
    // Прокручуємо лише сам список: scrollIntoView зрушив би й сторінку.
    list.current.scrollTo({
      top: row.offsetTop - list.current.clientHeight / 2 + row.clientHeight / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [current]);

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3">
      <h2 className="t-title-lg">{title ?? t("player.cues")}</h2>
      {cues.length === 0 ? (
        <p className="t-body-md text-on-surface-variant">{t("player.noSubtitles")}</p>
      ) : (
        <ol ref={list} className="relative flex min-h-0 flex-1 flex-col overflow-y-auto">
          {cues.map((cue, i) => (
            <li key={cue.index}>
              <button
                type="button"
                aria-current={i === current}
                onClick={() => onPick(cue)}
                className={cn(
                  "flex w-full gap-3 rounded-md px-3 py-2.5 text-left transition-state",
                  i === current ? "bg-surface-high" : "mouse:hover:bg-surface",
                )}
              >
                <span className="w-11 shrink-0 t-mono-md leading-[21px] text-on-surface-variant tabular-nums">
                  {formatTimecode(cue.start + offsetMs)}
                </span>
                <span className="min-w-0 t-body-md" lang={lang}>
                  {cue.text}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
});
