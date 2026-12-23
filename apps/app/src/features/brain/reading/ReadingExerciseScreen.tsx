import {
  isPaced,
  isPassed,
  nextWpm,
  passageWords,
  READING_MODES,
  type ReadingModeId,
  type ReadingResult,
} from "@study/core";
import { ScreenShell, Skeleton } from "@study/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { aiErrorKind } from "../../../shared/ai/client";
import { type MessageKey, useT } from "../../../shared/i18n";
import { loadReadings, saveReading } from "../../../shared/training/reading";
import { BigButton, BigLink } from "../../../shared/ui/Big";
import { IconLink } from "../../../shared/ui/ButtonLink";
import { bookPassage, builtinPassage, type LoadedPassage, PassageError } from "./loadPassage";
import { PacedText, WordByWord } from "./PacedText";
import { type Answered, FindInText, Questions } from "./Questions";

type Phase =
  | { kind: "intro" }
  | { kind: "read"; loaded: LoadedPassage; wpm: number }
  | { kind: "questions"; loaded: LoadedPassage; durationMs: number }
  | {
      kind: "result";
      loaded: LoadedPassage;
      wpm: number;
      answers: Answered[];
      saveFailed: boolean;
    };

/** Одна вправа зі скорочитання: правила → текст → питання → швидкість разом із розумінням. */
export function ReadingExerciseScreen({ mode: raw }: { mode: string }) {
  const t = useT();
  const mode: ReadingModeId = READING_MODES.find((m) => m === raw) ?? "normal";
  const [attempts, setAttempts] = useState<ReadingResult[] | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const startedAt = useRef(0);

  useEffect(() => {
    loadReadings()
      .then(setAttempts)
      .catch(() => {
        setAttempts([]);
        setError("training.loadFailed");
      });
  }, []);

  // Згорнутий додаток зупиняє показ, а час іде: таке читання не рахуємо.
  useEffect(() => {
    if (phase.kind !== "read") return;
    const onHide = () => {
      if (!document.hidden) return;
      setPhase({ kind: "intro" });
      setError("reading.interrupted");
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [phase.kind]);

  const speed = nextWpm(attempts ?? [], mode);
  const builtin = attempts && builtinPassage(attempts);

  async function start() {
    setError(null);
    setBusy(true);
    try {
      const loaded = builtin ?? (await bookPassage(mode, attempts ?? []));
      if (!loaded) return;
      startedAt.current = performance.now();
      setPhase({ kind: "read", loaded, wpm: speed });
    } catch (e) {
      setError(
        e instanceof PassageError ? `reading.errors.${e.reason}` : `ai.errors.${aiErrorKind(e)}`,
      );
    } finally {
      setBusy(false);
    }
  }

  const finish = useCallback(
    (loaded: LoadedPassage, answers: Answered[], words: number, durationMs: number) => {
      const wpm = Math.round(words / (durationMs / 60_000));
      const row = {
        mode,
        wpm,
        words,
        correct: answers.filter((a) => a.ok).length,
        total: answers.length,
        sourceKind: loaded.kind,
        sourceId: loaded.passage.id,
        durationMs,
      };
      saveReading(row)
        .then(() => loadReadings())
        .then((rows) => {
          setAttempts(rows);
          setPhase({ kind: "result", loaded, wpm, answers, saveFailed: false });
        })
        .catch(() => setPhase({ kind: "result", loaded, wpm, answers, saveFailed: true }));
    },
    [mode],
  );

  const title = t(`reading.modes.${mode}.title`);
  return (
    <ScreenShell
      immersive={phase.kind !== "intro"}
      primaryMaxWidth="reading"
      header={{
        title,
        plain: true,
        back: <IconLink to="/brain/reading" icon="arrow_back" label={t("reading.back")} />,
      }}
      primary={
        !attempts ? (
          <Skeleton className="h-40 w-full" />
        ) : phase.kind === "intro" ? (
          <div className="flex flex-col gap-6">
            <p className="t-body-lg">{t(`reading.modes.${mode}.rules`)}</p>
            {isPaced(mode) && (
              <div className="flex flex-col gap-0.5">
                <span className="t-label-sm text-on-surface-variant">{t("reading.speed")}</span>
                <span className="t-title-lg tabular-nums">
                  {t("reading.wpm", { value: speed })}
                </span>
              </div>
            )}
            <p className="t-body-md text-on-surface-variant">
              {builtin
                ? t(builtin.seen ? "reading.textSeen" : "reading.text", {
                    title: builtin.passage.title,
                  })
                : t("reading.textBook")}
            </p>
            {error && (
              <p className="t-body-md text-error" role="alert">
                {t(error)}
              </p>
            )}
            <BigButton disabled={busy} onClick={() => void start()}>
              {t(busy ? "reading.preparing" : "training.start")}
            </BigButton>
          </div>
        ) : phase.kind === "read" ? (
          <Reading
            mode={mode}
            loaded={phase.loaded}
            wpm={phase.wpm}
            onRead={(durationMs) =>
              setPhase({
                kind: "questions",
                loaded: phase.loaded,
                durationMs: durationMs ?? Math.round(performance.now() - startedAt.current),
              })
            }
            onFound={(answers, words, durationMs) =>
              finish(phase.loaded, answers, words, durationMs)
            }
          />
        ) : phase.kind === "questions" ? (
          <Questions
            passage={phase.loaded.passage}
            onDone={(answers) =>
              finish(phase.loaded, answers, passageWords(phase.loaded.passage), phase.durationMs)
            }
          />
        ) : (
          <Result
            phase={phase}
            next={isPaced(mode) ? speed : undefined}
            onAgain={() => {
              setError(null);
              setPhase({ kind: "intro" });
            }}
          />
        )
      }
    />
  );
}

function Reading({
  mode,
  loaded,
  wpm,
  onRead,
  onFound,
}: {
  mode: ReadingModeId;
  loaded: LoadedPassage;
  wpm: number;
  /** Без часу — рахувати від показу тексту. */
  onRead: (durationMs?: number) => void;
  onFound: (answers: Answered[], words: number, durationMs: number) => void;
}) {
  const t = useT();
  const { passage } = loaded;
  switch (mode) {
    case "find":
      return <FindInText passage={passage} onDone={onFound} />;
    case "rsvp":
      return <WordByWord paragraphs={passage.paragraphs} wpm={wpm} onEnd={onRead} />;
    case "guide":
    case "groups":
      return <PacedText paragraphs={passage.paragraphs} wpm={wpm} mode={mode} onEnd={onRead} />;
    case "normal":
      return (
        <div className="flex flex-col gap-4 pb-6 t-read">
          {passage.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
          <BigButton onClick={() => onRead()}>{t("reading.done")}</BigButton>
        </div>
      );
  }
}

function Result({
  phase: { loaded, wpm, answers, saveFailed },
  next,
  onAgain,
}: {
  phase: Extract<Phase, { kind: "result" }>;
  next?: number;
  onAgain: () => void;
}) {
  const t = useT();
  const correct = answers.filter((a) => a.ok).length;
  const passed = isPassed({ correct, total: answers.length });
  const missed = answers.filter((a) => !a.ok);
  return (
    <div className="flex min-h-[70dvh] flex-col justify-center gap-6 pb-6">
      <div className="flex flex-col gap-2">
        <p className="t-display-lg tabular-nums">{t("reading.wpm", { value: wpm })}</p>
        <p className="t-title-lg tabular-nums">
          {t("reading.understood", { correct, total: answers.length })}
        </p>
        <p className="t-body-lg text-on-surface-variant">
          {t(loaded.seen ? "reading.notCounted" : passed ? "reading.counted" : "reading.tooFast")}
          {next !== undefined && ` ${t("reading.nextSpeed", { value: next })}`}
        </p>
      </div>
      {saveFailed && (
        <p className="t-body-md text-error" role="alert">
          {t("training.saveFailed")}
        </p>
      )}
      {missed.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="t-title-md">{t("reading.missed")}</h2>
          <ul className="flex flex-col gap-3">
            {missed.map(({ question }) => (
              <li key={question.q} className="flex flex-col gap-0.5">
                <span className="t-body-md text-on-surface-variant">{question.q}</span>
                <span className="t-body-lg">{question.options[question.answer]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="grid grid-cols-2 gap-3">
        <BigLink to="/brain/reading" tone="quiet">
          {t("reading.back")}
        </BigLink>
        <BigButton onClick={onAgain}>{t("training.again")}</BigButton>
      </div>
    </div>
  );
}
