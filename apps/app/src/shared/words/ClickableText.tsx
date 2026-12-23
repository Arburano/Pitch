import { tokenize } from "@study/core";
import { cn } from "@study/ui";
import { memo, useMemo } from "react";
import type { StatusOf } from "./store";

export interface PickedWord {
  tokenIndex: number;
  text: string;
  norm: string;
}

/**
 * Текст, у якому кожне слово можна торкнути. Нове — підкреслене крапками, у картках — лінією,
 * вибране — залите. memo: рядок не перемальовується на кожне оновлення часу відео.
 */
export const ClickableText = memo(function ClickableText({
  text,
  selected,
  onWord,
  statusOf,
  lang = "en",
  className,
}: {
  text: string;
  /** Номер вибраного слова; null — нічого. */
  selected: number | null;
  onWord: (word: PickedWord) => void;
  statusOf: StatusOf;
  lang?: string;
  className?: string;
}) {
  const lines = useMemo(() => text.split("\n").map((line) => tokenize(line)), [text]);
  let counter = 0;
  return (
    <p className={cn("flex flex-col", className)} lang={lang}>
      {lines.map((tokens, li) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: рядки репліки — фіксовані позиції
        <span key={li}>
          {tokens.map((token) => {
            const tokenIndex = counter++;
            if (token.kind !== "word") return <span key={tokenIndex}>{token.text}</span>;
            const status = statusOf(token.norm);
            return (
              <button
                key={tokenIndex}
                type="button"
                aria-pressed={selected === tokenIndex}
                onClick={() => onWord({ tokenIndex, text: token.text, norm: token.norm })}
                className={cn(
                  "-mx-0.5 rounded-sm px-0.5 text-left underline-offset-[5px] transition-state",
                  selected === tokenIndex
                    ? "bg-accent text-on-accent"
                    : cn(
                        "mouse:hover:bg-surface-high",
                        status === "learning" && "underline decoration-accent decoration-2",
                        status === "new" &&
                          "underline decoration-on-surface-variant decoration-dotted decoration-2",
                      ),
                )}
              >
                {token.text}
              </button>
            );
          })}
        </span>
      ))}
    </p>
  );
});
