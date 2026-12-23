import { type Grade, gapSentence, previewCard, sameAnswer } from "@study/core";
import { cn, Icon, IconButton, ProgressBar, Skeleton, useLayoutClass, useShell } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  answerCard,
  type ContextRow,
  loadQueue,
  logMinutes,
  type ReviewItem,
} from "../../shared/cards/cards";
import { useFileUrl } from "../../shared/data/useFileUrl";
import { type MessageKey, useI18n } from "../../shared/i18n";
import { playSongSlice } from "../../shared/songs/slice";
import { canSpeak, speak } from "../../shared/speech";
import { BigButton, BigLink } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { formatInterval } from "../../shared/ui/interval";

/** Довше на одній картці — людина відійшла, у хвилини навчання це не рахуємо. */
const MAX_CARD_MS = 60_000;

const GRADE_KEYS: Record<Grade, MessageKey> = {
  1: "review.again",
  2: "review.hard",
  3: "review.good",
  4: "review.easy",
};

/** Повторення: одна картка, відповідь, чотири кнопки. Черга спільна для слів, цитат і висловів. */
export function ReviewScreen() {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const { setNavHidden } = useShell();
  const [queue, setQueue] = useState<ReviewItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState({ total: 0, remembered: 0 });
  const spent = useRef(0);
  const shownAt = useRef(Date.now());

  const reload = useCallback(async () => {
    try {
      setQueue(await loadQueue());
      setFailed(false);
    } catch {
      setFailed(true);
    }
    shownAt.current = Date.now();
  }, []);

  useEffect(() => void reload(), [reload]);
  useEffect(() => {
    setNavHidden(layout === "compact" || layout === "compact-landscape");
    return () => setNavHidden(false);
  }, [layout, setNavHidden]);
  // Вийшли посеред черги — час усе одно зараховується.
  useEffect(
    () => () => {
      void logMinutes("review", spent.current).catch(() => undefined);
      spent.current = 0;
    },
    [],
  );

  const item = queue?.[0];

  async function grade(g: Grade) {
    if (!item) return;
    spent.current += Math.min(MAX_CARD_MS, Date.now() - shownAt.current);
    try {
      await answerCard(item.card, g);
      setDone((d) => ({ total: d.total + 1, remembered: d.remembered + (g > 1 ? 1 : 0) }));
      await reload();
    } catch {
      setFailed(true);
    }
  }

  const left = queue?.length ?? 0;
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center gap-3 px-3 pt-[calc(10px+var(--safe-top))] pb-2 expanded:px-6">
        <IconLink to="/" icon="close" label={t("review.finish")} />
        <div className="min-w-0 flex-1">
          <ProgressBar
            value={left + done.total ? done.total / (left + done.total) : 0}
            label={t("review.title")}
          />
        </div>
        <span className="min-w-8 text-right t-title-md tabular-nums">{left || ""}</span>
      </header>
      {failed ? (
        <Center>
          <p className="t-title-lg">{t("review.failed")}</p>
          <BigButton onClick={() => void reload()}>{t("review.retry")}</BigButton>
        </Center>
      ) : !queue ? (
        <Center>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-10 w-2/3" />
        </Center>
      ) : item ? (
        <ReviewCard key={`${item.card.id}:${item.card.rev}`} item={item} onGrade={grade} />
      ) : done.total > 0 ? (
        <Center>
          <div className="flex flex-col gap-2">
            <p className="t-display-lg-m">{t("review.doneTitle")}</p>
            <p className="t-body-lg text-on-surface-variant">
              {t("review.doneText", {
                count: done.total,
                remembered: done.remembered,
              })}
            </p>
          </div>
          <BigLink to="/">{t("review.toHome")}</BigLink>
        </Center>
      ) : (
        <Center>
          <div className="flex flex-col gap-2">
            <p className="t-display-lg-m">{t("review.emptyTitle")}</p>
            <p className="t-body-lg text-on-surface-variant">{t("review.emptyText")}</p>
          </div>
          <BigLink to="/languages">{t("review.toLanguages")}</BigLink>
        </Center>
      )}
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-center gap-6 px-5 pb-[calc(24px+var(--safe-bottom))]">
      {children}
    </main>
  );
}

function ReviewCard({ item, onGrade }: { item: ReviewItem; onGrade: (g: Grade) => Promise<void> }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { card, word } = item;
  // Щоразу інше речення, якщо їх кілька: слово запам'ятовується, а не картинка картки.
  const context = item.contexts[card.reps % Math.max(1, item.contexts.length)];
  const gap = useMemo(
    () => (context ? gapSentence(context.sentence, context.surface) : null),
    [context],
  );
  // Після знайомства чергуємо: зрозуміти слово ↔ згадати його самому.
  const recall = Boolean(word?.meaning && gap && card.state === 2 && card.reps % 2 === 1);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [next, setNext] = useState<Record<Grade, number> | null>(null);
  const [busy, setBusy] = useState(false);
  const image = useFileUrl(context?.frameRef);
  const right = recall && gap ? sameAnswer(typed, gap.answer) : null;

  useEffect(() => {
    previewCard(card, Date.now())
      .then(setNext)
      .catch(() => undefined);
  }, [card]);

  const answer = useCallback(
    async (g: Grade) => {
      if (busy) return;
      setBusy(true);
      await onGrade(g);
      setBusy(false);
    },
    [busy, onGrade],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea")) return;
      if (e.key === "Escape") void navigate({ to: "/" });
      else if (!open && (e.key === " " || e.key === "Enter")) setOpen(true);
      else if (open && e.key >= "1" && e.key <= "4") void answer(Number(e.key) as Grade);
      else if (open && e.key === " ") void answer(3);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, answer, navigate]);

  return (
    <>
      <main className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col overflow-y-auto px-5">
        <div className="my-auto flex flex-col gap-5 py-4">
          {image && (
            <img
              src={image}
              alt=""
              className={cn(
                "max-h-[30dvh] w-full rounded-lg object-cover",
                open && "landscape:hidden",
              )}
            />
          )}
          {context?.sourceKind === "song" && context.sourceId && context.startMs !== null && (
            <button
              type="button"
              aria-label={t("songs.hearLine")}
              onClick={() => {
                const { sourceId, startMs, endMs, sentence } = context;
                if (!sourceId || startMs === null) return;
                void playSongSlice(sourceId, startMs, endMs ?? startMs + 4000).then((ok) => {
                  // Пісня лишилась на іншому пристрої — рядок прочитає системний голос.
                  if (!ok) speak(sentence, word?.lang);
                });
              }}
              className="flex size-16 items-center justify-center rounded-play bg-accent text-on-accent"
            >
              <Icon name="music_note" filled size={32} />
            </button>
          )}
          {word ? (
            recall && gap ? (
              <>
                <p className="t-body-lg text-on-surface-variant">
                  {t("review.recallPrompt", { meaning: word.meaning ?? "" })}
                </p>
                <p className="t-headline-md" lang={word.lang}>
                  {gap.before}
                  <span className={cn(open ? "text-accent" : "text-on-surface-muted")}>
                    {open ? gap.answer : "_".repeat(Math.min(12, gap.answer.length))}
                  </span>
                  {gap.after}
                </p>
              </>
            ) : (
              <>
                {gap ? (
                  <p className="t-headline-md" lang={word.lang}>
                    {gap.before}
                    <span className="text-accent">{gap.answer}</span>
                    {gap.after}
                  </p>
                ) : (
                  <p className="t-display-lg-m" lang={word.lang}>
                    {word.lemma}
                  </p>
                )}
                {!open && (
                  <p className="t-body-lg text-on-surface-variant">{t("review.meaningPrompt")}</p>
                )}
              </>
            )
          ) : (
            <p className="whitespace-pre-line t-headline-md">{card.front}</p>
          )}

          {recall && !open && (
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                setOpen(true);
              }}
            >
              <input
                // biome-ignore lint/a11y/noAutofocus: єдине поле екрана, відповідь починається з нього
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-label={t("review.typeWord")}
                placeholder={t("review.typeWord")}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                lang={word?.lang}
                className="h-(--st-btn) w-full rounded-btn bg-surface px-5 t-title-md outline-none placeholder:text-on-surface-muted focus-visible:outline-2 focus-visible:outline-accent"
              />
            </form>
          )}

          {open && (
            <div className="flex flex-col gap-4 rounded-lg bg-surface p-5">
              {word ? (
                <WordAnswer item={item} context={context} typed={typed} right={right} />
              ) : (
                <p className="whitespace-pre-line t-body-lg">{card.back}</p>
              )}
            </div>
          )}
        </div>
      </main>
      <footer className="mx-auto w-full max-w-[640px] shrink-0 px-5 pt-2 pb-[calc(16px+var(--safe-bottom))]">
        {open ? (
          <div className="grid grid-cols-4 gap-2">
            {([1, 2, 3, 4] as const).map((g) => (
              <button
                key={g}
                type="button"
                disabled={busy}
                onClick={() => void answer(g)}
                className={cn(
                  "flex min-h-16 flex-col items-center justify-center rounded-btn px-1 transition-state disabled:opacity-50",
                  g === (right === false ? 1 : 3)
                    ? "bg-accent text-on-accent"
                    : "bg-surface-high mouse:hover:bg-surface-highest",
                )}
              >
                <span className="t-label-lg">{t(GRADE_KEYS[g])}</span>
                <span className="t-label-sm opacity-75 tabular-nums">
                  {next ? formatInterval(t, locale, next[g]) : ""}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <BigButton className="w-full" onClick={() => setOpen(true)}>
            {recall ? t("review.check") : t("review.show")}
          </BigButton>
        )}
      </footer>
    </>
  );
}

function WordAnswer({
  item: { word },
  context,
  typed,
  right,
}: {
  item: ReviewItem;
  context: ContextRow | undefined;
  typed: string;
  right: boolean | null;
}) {
  const { t } = useI18n();
  if (!word) return null;
  return (
    <>
      {right !== null && typed.trim() !== "" && (
        <p className={cn("t-title-md", right ? "text-accent" : "text-error")}>
          {right ? t("review.right") : t("review.wrong", { typed: typed.trim() })}
        </p>
      )}
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="t-headline-md break-words" lang={word.lang}>
            {word.lemma}
          </p>
          {word.ipa && <p className="t-body-md text-on-surface-variant">{word.ipa}</p>}
        </div>
        {canSpeak() && (
          <IconButton
            icon="volume_up"
            variant="secondary"
            label={t("words.listen")}
            onClick={() => speak(context?.sentence ?? word.lemma, word.lang)}
          />
        )}
      </div>
      <p className="t-body-lg font-semibold">{word.meaning}</p>
      {context?.translation && (
        <p className="t-body-md text-on-surface-variant">{context.translation}</p>
      )}
      {context?.sourceTitle && (
        <p className="truncate t-body-md text-on-surface-muted">{context.sourceTitle}</p>
      )}
    </>
  );
}
