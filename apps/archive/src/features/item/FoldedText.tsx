import { useState } from "react";
import { useT } from "../../i18n";
import { isLongText } from "../../shared/itemView";

/** Довгий текст у згортці: `lines` рядків, далі «Показати все» / «Згорнути». */
export function FoldedText({
  title,
  text,
  lines = 8,
}: {
  title: string;
  text: string;
  lines?: number;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const long = isLongText(text, lines);
  const folded = long && !open;
  return (
    <section className="flex flex-col gap-2 px-page">
      <h2 className="t-title text-on-surface">{title}</h2>
      <p
        className="t-body whitespace-pre-line text-on-surface-variant select-text"
        style={
          folded
            ? {
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: lines,
                overflow: "hidden",
              }
            : undefined
        }
      >
        {text}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="t-label min-h-11 self-start text-on-surface-variant transition-state hover:text-on-surface"
        >
          {open ? t("item.showLess") : t("item.showAll")}
        </button>
      )}
    </section>
  );
}
