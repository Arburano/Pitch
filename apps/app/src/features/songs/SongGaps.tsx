import { gapTasks, type LineNotes, sameAnswer } from "@study/core";
import { cn, Icon, IconButton, ProgressBar } from "@study/ui";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useT } from "../../shared/i18n";
import { RATES } from "../../shared/media/PlayControls";
import type { usePlayback } from "../../shared/media/usePlayback";
import type { Song } from "../../shared/songs/store";
import { BigButton } from "../../shared/ui/Big";
import type { StatusOf } from "../../shared/words/store";
import { TextButton } from "../../shared/words/WordCard";

/** На слух: рядок грає й зупиняється, одне слово треба вписати. */
export function SongGaps({
  song,
  notes,
  statusOf,
  playback,
  rate,
  onRate,
  onClose,
}: {
  song: Song;
  notes: LineNotes[] | null;
  statusOf: StatusOf;
  playback: ReturnType<typeof usePlayback>;
  rate: number;
  onRate: (rate: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  // Набір фіксується на початку: додане слово не має перемішати завдання посеред вправи.
  const [tasks] = useState(() => gapTasks(song.lines, statusOf));
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState("");
  const [checked, setChecked] = useState(false);
  const [right, setRight] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const task = tasks[at];
  const line = task && song.lines[task.line];
  const ok = task ? sameAnswer(typed, task.answer) : false;

  const { seek, play } = playback;
  const start = line?.start;
  useEffect(() => {
    if (start === undefined) return;
    seek(start);
    play();
    input.current?.focus();
  }, [start, seek, play]);
  useEffect(() => {
    if (checked) next.current?.focus();
  }, [checked]);

  function check(e: FormEvent) {
    e.preventDefault();
    if (checked) return;
    setChecked(true);
    if (ok) setRight((n) => n + 1);
  }

  if (!task || !line) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col justify-center gap-6 px-5">
        <div className="flex flex-col gap-2">
          <p className="t-display-lg-m">
            {tasks.length > 0
              ? t("songs.gapsDone", { right, total: tasks.length })
              : t("songs.gapsNone")}
          </p>
          {tasks.length > 0 && (
            <p className="t-body-lg text-on-surface-variant">{t("songs.gapsHint")}</p>
          )}
        </div>
        <BigButton onClick={onClose}>{t("songs.toSong")}</BigButton>
      </main>
    );
  }

  const nextRate = RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length] ?? 1;
  return (
    <form onSubmit={check} className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center gap-3 px-3 pt-[calc(10px+var(--safe-top))] pb-2 expanded:px-6">
        <IconButton icon="close" label={t("songs.toSong")} onClick={onClose} />
        <div className="flex-1">
          <ProgressBar value={at / tasks.length} label={t("songs.gaps")} />
        </div>
        <span className="t-title-md tabular-nums">
          {at + 1}/{tasks.length}
        </span>
      </header>
      <div className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col overflow-y-auto px-5">
        <div className="my-auto flex flex-col gap-5 py-4 landscape:gap-3">
          <p className="t-headline-md" lang={song.lang}>
            {task.before}
            <span
              className={checked ? (ok ? "text-accent" : "text-error") : "text-on-surface-muted"}
            >
              {checked ? task.answer : "_".repeat(Math.min(12, task.answer.length))}
            </span>
            {task.after}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={t("player.repeat")}
              onClick={() => {
                seek(line.start);
                play();
              }}
              className="flex size-14 items-center justify-center rounded-btn bg-surface-high transition-state mouse:hover:bg-surface-highest"
            >
              <Icon name={playback.playing ? "graphic_eq" : "replay"} size={28} />
            </button>
            <button
              type="button"
              aria-label={t("player.speed", { value: `${rate}×` })}
              onClick={() => onRate(nextRate)}
              className={cn(
                "flex h-14 min-w-14 items-center justify-center rounded-btn px-3 t-title-md tabular-nums",
                rate !== 1 && "text-accent",
              )}
            >
              {`${rate}×`}
            </button>
          </div>
          <input
            ref={input}
            value={typed}
            readOnly={checked}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={t("songs.whatDidYouHear")}
            aria-label={t("songs.whatDidYouHear")}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            lang={song.lang}
            className="h-(--st-btn) w-full rounded-btn bg-surface px-5 t-title-md outline-none placeholder:text-on-surface-muted focus-visible:outline-2 focus-visible:outline-accent"
          />
          {checked && notes?.[task.line]?.translation && (
            <p className="t-body-lg text-on-surface-variant">{notes[task.line]?.translation}</p>
          )}
        </div>
      </div>
      <footer className="mx-auto flex w-full max-w-[640px] shrink-0 flex-col items-center gap-1 px-5 pt-2 pb-[calc(16px+var(--safe-bottom))]">
        {checked ? (
          <button
            ref={next}
            type="button"
            className="min-h-(--st-btn) w-full rounded-btn bg-accent px-5 t-label-lg text-on-accent"
            onClick={() => {
              setAt(at + 1);
              setTyped("");
              setChecked(false);
            }}
          >
            {t("songs.next")}
          </button>
        ) : (
          <>
            <BigButton type="submit" className="w-full" disabled={!typed.trim()}>
              {t("review.check")}
            </BigButton>
            <TextButton onClick={() => setChecked(true)}>{t("songs.showWord")}</TextButton>
          </>
        )}
      </footer>
    </form>
  );
}
