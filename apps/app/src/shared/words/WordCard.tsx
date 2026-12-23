import { type SavedStatus, tokenize } from "@study/core";
import { cn, Icon, IconButton, Skeleton } from "@study/ui";
import { useEffect, useState } from "react";
import { aiErrorKind, askGemini } from "../ai/client";
import { ensureAi } from "../ai/consent";
import { addWord, removeWord, setWordStatus, type WordContext } from "../cards/cards";
import { type DictionaryHit, lookup, useDictionary } from "../dictionary";
import { DictionaryInstall } from "../dictionary/DictionaryInstall";
import { type MessageKey, useT } from "../i18n";
import { useSettings } from "../settings/store";
import { canSpeak, speak } from "../speech";
import { BigButton } from "../ui/Big";
import { useSavedWords } from "./store";

const POS = new Set(
  "noun verb adj adv pron prep conj article det num intj particle phrase prep_phrase contraction prefix suffix proverb".split(
    " ",
  ),
);

/** Наступні два слова після вибраного (для фразових дієслів: gave → up on). */
export function nextWords(text: string, tokenIndex: number): string[] {
  return text
    .split("\n")
    .flatMap((line) => tokenize(line))
    .slice(tokenIndex + 1)
    .filter((tk) => tk.kind === "word")
    .slice(0, 2)
    .map((tk) => tk.norm);
}

interface Meaning {
  pos: string;
  text: string;
  gloss: string | null;
}

/** Значення статті: з перекладом першими; без українського — тлумачення. */
function meaningsOf(hit: DictionaryHit, translated: boolean): Meaning[] {
  const out = hit.senses.map((s) => {
    const uk = s.translations.slice(0, 4).join(", ");
    const useUk = translated && uk !== "";
    return {
      pos: s.pos,
      text: useUk ? uk : (s.glosses[0] ?? uk),
      gloss: useUk ? (s.glosses[0] ?? null) : (s.glosses[1] ?? null),
      rank: useUk ? 0 : 1,
    };
  });
  return out.filter((m) => m.text).sort((a, b) => a.rank - b.rank);
}

const EXPLAIN_SCHEMA = {
  type: "OBJECT",
  properties: {
    lemma: { type: "STRING" },
    meaning: { type: "STRING" },
    note: { type: "STRING" },
  },
  required: ["lemma", "meaning"],
};

type Found = { key: string; hits: DictionaryHit[] } | null;

export interface CardWord {
  /** Слово, як його торкнули, і нормалізоване. */
  text: string;
  norm: string;
  /** Наступні слова (`nextWords`) — щоб упізнати «give up». */
  next: readonly string[];
  lang: string;
}

/**
 * Картка слова: лема, вимова, значення (можна вибрати інше) і «Додати слово». Спільна для
 * відео, пісень і книг: джерело дає `context`, з якого складається картка повторення.
 */
export function WordCard({
  word,
  context,
  onClose,
  ai = true,
  className,
}: {
  word: CardWord;
  context: () => WordContext | Promise<WordContext>;
  onClose?: () => void;
  /** false — текст джерела не можна надсилати в Gemini. */
  ai?: boolean;
  className?: string;
}) {
  const t = useT();
  const info = useDictionary((s) => s.info);
  const refreshDictionary = useDictionary((s) => s.refresh);
  const uk = useSettings((s) => s.translationLang) === "uk";
  const { words, refresh } = useSavedWords();
  const [found, setFound] = useState<Found>(null);
  const [choice, setChoice] = useState(0);
  const [hitIndex, setHitIndex] = useState(0);
  const [explained, setExplained] = useState<{
    lemma: string;
    meaning: string;
    note: string;
  } | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const english = word.lang === "en";
  const next = word.next.join(" ");
  const key = `${word.norm}|${next}|${info?.built ?? ""}`;

  useEffect(() => {
    if (info === undefined) void refreshDictionary();
  }, [info, refreshDictionary]);

  useEffect(() => {
    setChoice(0);
    setHitIndex(0);
    setExplained(null);
    setError(null);
    if (!info || !english) {
      setFound({ key, hits: [] });
      return;
    }
    let alive = true;
    lookup(word.norm, next ? next.split(" ") : []).then(
      (hits) => alive && setFound({ key, hits }),
      () => alive && setFound({ key, hits: [] }),
    );
    return () => {
      alive = false;
    };
  }, [info, english, key, word.norm, next]);

  if (english && info === undefined) return <Loading className={className} />;
  if (found?.key !== key) return <Loading className={className} />;

  const hit = found.hits[hitIndex];
  const meanings = hit ? meaningsOf(hit, uk) : [];
  const lemma = explained?.lemma ?? hit?.word ?? word.norm;
  const saved = words.get(lemma);
  const chosen = meanings[choice];
  const meaning = explained?.meaning ?? chosen?.text ?? null;
  const entry = {
    lemma,
    lang: word.lang,
    pos: explained ? null : (chosen?.pos ?? null),
    ipa: hit?.ipa ?? null,
    meaning,
    rank: hit?.rank ?? null,
  };

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch {
      setError("words.saveFailed");
    } finally {
      setBusy(false);
    }
  };

  async function explain() {
    if (!(await ensureAi())) return;
    setExplaining(true);
    setError(null);
    try {
      const { sentence } = await context();
      const answer = await askGemini({
        system: `You help a ${uk ? "Ukrainian" : "learner"} speaker read authentic ${word.lang} text. Explain what the given word means in this exact sentence. If the word is part of a phrasal verb or a fixed expression, use the whole expression as "lemma"; otherwise the dictionary form. "meaning": a short translation into ${uk ? "Ukrainian" : "simple English"}, at most 6 words. "note": one short sentence in ${uk ? "Ukrainian" : "English"} about grammar, register or slang, or an empty string when there is nothing useful to add.`,
        prompt: `Sentence: ${sentence}\nWord: ${word.text}`,
        schema: EXPLAIN_SCHEMA,
      });
      setExplained({
        lemma: String(answer.lemma ?? word.norm).toLowerCase(),
        meaning: String(answer.meaning ?? ""),
        note: String(answer.note ?? ""),
      });
    } catch (e) {
      setError(`ai.errors.${aiErrorKind(e)}`);
    } finally {
      setExplaining(false);
    }
  }

  const pos = (p: string) => (POS.has(p) ? t(`dictionary.pos.${p}` as MessageKey) : p);
  const status: SavedStatus | undefined = saved?.status;

  return (
    <section className={cn("flex flex-col gap-3 rounded-lg bg-surface p-4", className)}>
      <header className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="t-headline-md break-words" lang={word.lang}>
            {lemma}
          </h3>
          {(chosen || hit?.ipa) && (
            <p className="t-body-md text-on-surface-variant">
              {[explained ? null : chosen && pos(chosen.pos), hit?.ipa].filter(Boolean).join(", ")}
            </p>
          )}
        </div>
        {canSpeak() && (
          <IconButton
            icon="volume_up"
            label={t("words.listen")}
            variant="secondary"
            onClick={() => speak(lemma, word.lang)}
          />
        )}
        {onClose && <IconButton icon="close" label={t("common.close")} onClick={onClose} />}
      </header>

      {english && info === null && <DictionaryInstall />}
      {explained ? (
        <div className="flex flex-col gap-1">
          <p className="t-title-md">{explained.meaning}</p>
          {explained.note && <p className="t-body-md text-on-surface-variant">{explained.note}</p>}
        </div>
      ) : meanings.length > 0 ? (
        <Meanings meanings={meanings} choice={choice} onChoice={setChoice} pos={pos} />
      ) : (
        info !== null && (
          <p className="t-body-md text-on-surface-variant">{t("dictionary.notFound")}</p>
        )
      )}
      {!explained && found.hits.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="t-body-md text-on-surface-variant">{t("words.maybe")}</span>
          {found.hits.map((h, i) =>
            i === hitIndex ? null : (
              <button
                key={h.word}
                type="button"
                lang={word.lang}
                className="min-h-9 rounded-sm bg-surface-high px-3 t-label-lg touch:min-h-11"
                onClick={() => {
                  setHitIndex(i);
                  setChoice(0);
                }}
              >
                {h.word}
              </button>
            ),
          )}
        </div>
      )}

      {error && (
        <p className="t-body-md text-error" role="alert">
          {t(error)}
        </p>
      )}

      {status === "learning" || status === "unknown" ? (
        <div className="flex items-center gap-3">
          <span className="flex min-h-11 flex-1 items-center gap-2 t-label-lg text-accent">
            <Icon name="check" />
            {t("words.inCards")}
          </span>
          <TextButton disabled={busy} onClick={() => act(() => removeWord(saved?.id ?? ""))}>
            {t("words.remove")}
          </TextButton>
        </div>
      ) : (
        <BigButton
          disabled={busy || !meaning}
          onClick={() =>
            act(async () => {
              const ctx = await context();
              // «give up» — у картці виділяється весь вислів, а не лише торкнуте слово
              const size = lemma.split(" ").length;
              const surface = [word.text, ...word.next.slice(0, size - 1)].join(" ");
              await addWord(entry, { ...ctx, surface });
            })
          }
        >
          {t("words.add")}
        </BigButton>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        {!explained && ai && (
          <TextButton disabled={explaining} onClick={() => void explain()}>
            {explaining ? t("words.explaining") : t("words.explain")}
          </TextButton>
        )}
        {status !== "known" && (
          <TextButton disabled={busy} onClick={() => act(() => setWordStatus(entry, "known"))}>
            {t("words.known")}
          </TextButton>
        )}
      </div>
    </section>
  );
}

function Meanings({
  meanings,
  choice,
  onChoice,
  pos,
}: {
  meanings: Meaning[];
  choice: number;
  onChoice: (i: number) => void;
  pos: (p: string) => string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const current = meanings[choice];
  if (!current) return null;
  if (open)
    return (
      <ul className="flex flex-col gap-1">
        {meanings.slice(0, 6).map((m, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: порядок значень статті фіксований
          <li key={i}>
            <button
              type="button"
              aria-pressed={i === choice}
              onClick={() => {
                onChoice(i);
                setOpen(false);
              }}
              className={cn(
                "flex min-h-11 w-full flex-col justify-center rounded-sm px-3 py-1.5 text-left transition-state",
                i === choice ? "bg-surface-high" : "mouse:hover:bg-surface-high",
              )}
            >
              <span className="t-title-md">{m.text}</span>
              <span className="line-clamp-1 t-body-md text-on-surface-variant">
                {m.gloss ?? pos(m.pos)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  return (
    <div className="flex flex-col gap-1">
      <p className="t-title-md">{current.text}</p>
      {current.gloss && (
        <p className="line-clamp-2 t-body-md text-on-surface-variant" lang="en">
          {current.gloss}
        </p>
      )}
      {meanings.length > 1 && (
        <TextButton className="self-start" onClick={() => setOpen(true)}>
          {t("words.otherMeanings", { count: Math.min(5, meanings.length - 1) })}
        </TextButton>
      )}
    </div>
  );
}

export function TextButton({ className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        "min-h-9 t-label-lg text-on-surface-variant transition-state disabled:opacity-40 touch:min-h-11 mouse:hover:text-on-surface",
        className,
      )}
      {...rest}
    />
  );
}

function Loading({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3 rounded-lg bg-surface p-4", className)}>
      <Skeleton className="h-7 w-1/2" />
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="h-(--st-btn) w-full" />
    </div>
  );
}
