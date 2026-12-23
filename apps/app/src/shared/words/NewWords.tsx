import type { Coverage } from "@study/core";
import { cn, IconButton } from "@study/ui";
import { useEffect, useState } from "react";
import { addWord, removeWord, type WordContext } from "../cards/cards";
import { type DictionaryHit, lookup, useDictionary } from "../dictionary";
import { useT } from "../i18n";
import { useSettings } from "../settings/store";
import { canSpeak, speak } from "../speech";
import { useSavedWords } from "./store";

/** Нові слова тексту зі значеннями: додати ще до того, як слухати чи читати. */
export function NewWords({
  fresh,
  context,
  limit = 8,
  className,
}: {
  fresh: Coverage["fresh"];
  /** Речення, де слово трапилось, — для картки. */
  context: (norm: string) => WordContext;
  limit?: number;
  className?: string;
}) {
  const t = useT();
  const uk = useSettings((s) => s.translationLang) === "uk";
  const info = useDictionary((s) => s.info);
  const { words, refresh } = useSavedWords();
  // Список не скорочується, коли слово додали: воно лишається з позначкою.
  const [shown, setShown] = useState<{ norm: string; hit: DictionaryHit }[]>([]);
  const [size, setSize] = useState(limit);
  const key = fresh.map((f) => f.norm).join(" ");

  // biome-ignore lint/correctness/useExhaustiveDependencies: список фіксується раз на словник і розмір
  useEffect(() => {
    if (!info || !key) return;
    let alive = true;
    const wanted = [
      ...shown.map((s) => s.norm),
      ...fresh.map((f) => f.norm).filter((n) => !shown.some((s) => s.norm === n)),
    ].slice(0, size);
    Promise.all(wanted.map(async (norm) => ({ norm, hit: (await lookup(norm, []))[0] })))
      .then((rows) => {
        if (!alive) return;
        const seen = new Set<string>();
        setShown(
          rows.flatMap(({ norm, hit }) => {
            if (!hit || seen.has(hit.word)) return [];
            seen.add(hit.word);
            return [{ norm, hit }];
          }),
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [info, size, key.length > 0]);

  if (shown.length === 0) return null;
  return (
    <div className={cn("flex flex-col", className)}>
      <ul className="flex flex-col">
        {shown.map(({ norm, hit }) => {
          const sense = hit.senses.find((s) => uk && s.translations.length > 0) ?? hit.senses[0];
          const meaning =
            (uk && sense?.translations.slice(0, 3).join(", ")) || sense?.glosses[0] || "";
          const saved = words.get(hit.word);
          return (
            <li key={hit.word} className="flex min-h-14 items-center gap-2">
              <button
                type="button"
                disabled={!canSpeak()}
                onClick={() => speak(hit.word)}
                className="flex min-w-0 flex-1 flex-col py-1.5 text-left"
              >
                <span className="flex items-baseline gap-2">
                  <span className="t-title-md" lang="en">
                    {hit.word}
                  </span>
                  <span className="truncate t-body-md text-on-surface-muted">{hit.ipa}</span>
                </span>
                <span className="line-clamp-1 t-body-md text-on-surface-variant">{meaning}</span>
              </button>
              <IconButton
                icon={saved ? "check" : "add"}
                variant="secondary"
                className={cn(saved && "text-accent")}
                label={saved ? t("words.remove") : t("words.add")}
                aria-pressed={saved !== undefined}
                onClick={() =>
                  void (
                    saved
                      ? removeWord(saved.id)
                      : addWord(
                          {
                            lemma: hit.word,
                            lang: "en",
                            pos: sense?.pos,
                            ipa: hit.ipa,
                            meaning,
                            rank: hit.rank,
                          },
                          context(norm),
                        )
                  ).then(refresh)
                }
              />
            </li>
          );
        })}
      </ul>
      {fresh.length > size && (
        <button
          type="button"
          className="min-h-11 self-start t-label-lg text-on-surface-variant"
          onClick={() => setSize(size + limit)}
        >
          {t("words.more", { count: fresh.length - size })}
        </button>
      )}
    </div>
  );
}
