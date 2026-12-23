import { type Expression, firstNewCues, type LineNotes } from "@study/core";
import { cn, Icon, IconButton, Sheet, useLayoutClass } from "@study/ui";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addWord } from "../../shared/cards/cards";
import { useT } from "../../shared/i18n";
import { CueList } from "../../shared/media/CueList";
import { PlayControls } from "../../shared/media/PlayControls";
import { Timeline } from "../../shared/media/Timeline";
import type { usePlayback } from "../../shared/media/usePlayback";
import type { Song } from "../../shared/songs/store";
import { BigButton } from "../../shared/ui/Big";
import { ART } from "../../shared/ui/HeroScreen";
import { ClickableText, type PickedWord } from "../../shared/words/ClickableText";
import { type StatusOf, useSavedWords } from "../../shared/words/store";
import { nextWords, WordCard } from "../../shared/words/WordCard";
import { songContext } from "./SongScreen";

type Picked = PickedWord & { line: number };

/** Слухання: рядок у такт, слова й вислови — під ним. Без часу в тексті — увесь текст списком. */
export function SongPlayer({
  song,
  notes,
  statusOf,
  playback,
  rate,
  onRate,
  loop,
  onLoop,
  onClose,
  video,
}: {
  song: Song;
  notes: LineNotes[] | null;
  statusOf: StatusOf;
  playback: ReturnType<typeof usePlayback>;
  rate: number;
  onRate: (rate: number) => void;
  loop: boolean;
  onLoop: () => void;
  onClose: () => void;
  /** Програвач YouTube — замість картинки. */
  video: ReactNode;
}) {
  const t = useT();
  const layout = useLayoutClass();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [allText, setAllText] = useState(false);
  const pausedByTap = useRef(false);
  const landscape = layout === "compact-landscape";
  const wide = layout === "expanded" || layout === "medium";

  useEffect(() => {
    if (!playback.playing) return;
    pausedByTap.current = false;
    if (song.timed) setPicked(null);
  }, [playback.playing, song.timed]);

  const index = picked?.line ?? Math.max(0, playback.lastCueIndex);
  const line = song.lines[index];
  const ticks = useMemo(
    () => (song.timed ? firstNewCues(song.lines, statusOf) : []),
    [song, statusOf],
  );

  const pick = useCallback(
    (at: number) => (word: PickedWord) => {
      if (playback.playing) {
        pausedByTap.current = true;
        playback.pause();
      }
      setPicked({ ...word, line: at });
    },
    [playback.playing, playback.pause],
  );
  const close = () => {
    setPicked(null);
    if (pausedByTap.current) playback.play();
    pausedByTap.current = false;
  };

  const card =
    picked && line ? (
      <WordCard
        word={{
          text: picked.text,
          norm: picked.norm,
          next: nextWords(line.text, picked.tokenIndex),
          lang: song.lang,
        }}
        context={() => songContext(song, notes, picked.line, picked.text)}
        onClose={close}
        className={landscape ? "bg-transparent p-0" : undefined}
      />
    ) : song.timed && notes?.[index]?.expressions.length ? (
      <div className="flex flex-col gap-3">
        {notes[index].expressions.map((e) => (
          <ExpressionCard
            key={e.text}
            expression={e}
            onAdd={() =>
              addWord(
                { lemma: e.text.toLowerCase(), lang: song.lang, pos: "phrase", meaning: e.meaning },
                songContext(song, notes, index, e.text),
              )
            }
          />
        ))}
      </div>
    ) : null;

  const lineSize = wide ? "t-subtitle-xl items-center text-center" : "t-subtitle";
  const nearby = (at: number) => {
    const text = song.lines[at]?.text;
    return text ? (
      <button
        type="button"
        onClick={() => playback.seek(song.lines[at]?.start ?? 0)}
        className={cn(
          "min-h-9 text-left t-body-lg text-on-surface opacity-50 transition-state mouse:hover:opacity-80",
          wide && "text-center",
        )}
        lang={song.lang}
      >
        {text}
      </button>
    ) : (
      <span className="min-h-9" aria-hidden="true" />
    );
  };

  const words = song.timed ? (
    <div className={cn("flex flex-col gap-2", wide && "items-center")}>
      {!landscape && nearby(index - 1)}
      {line && (
        <ClickableText
          key={line.index}
          text={line.text}
          lang={song.lang}
          selected={picked?.tokenIndex ?? null}
          onWord={pick(index)}
          statusOf={statusOf}
          className={lineSize}
        />
      )}
      {notes?.[index]?.translation && (
        <p className={cn("t-body-lg text-on-surface-variant", wide && "text-center")}>
          {notes[index].translation}
        </p>
      )}
      {nearby(index + 1)}
    </div>
  ) : (
    <ol className="flex flex-col gap-4">
      {song.lines.map((l) => (
        <li key={l.index} className="flex flex-col gap-1">
          <ClickableText
            text={l.text}
            lang={song.lang}
            selected={picked?.line === l.index ? picked.tokenIndex : null}
            onWord={pick(l.index)}
            statusOf={statusOf}
            className="t-title-lg"
          />
          {notes?.[l.index]?.translation && (
            <p className="t-body-md text-on-surface-variant">{notes[l.index]?.translation}</p>
          )}
          {notes?.[l.index]?.expressions.map((e) => (
            <p key={e.text} className="t-body-md">
              <span className="text-accent" lang={song.lang}>
                {e.text}
              </span>
              {`: ${e.meaning}`}
            </p>
          ))}
        </li>
      ))}
    </ol>
  );

  const transport = song.audioRef && (
    <div className="flex flex-col gap-1">
      {playback.error && (
        <p className="t-body-md text-error" role="alert">
          {t("songs.audioError")}
        </p>
      )}
      <Timeline
        second={playback.second}
        duration={playback.duration || (song.durationMs ?? 0)}
        ticks={ticks}
        onSeek={playback.seek}
      />
      <PlayControls
        playback={playback}
        rate={rate}
        onRate={onRate}
        hasLines={song.timed}
        loop={{ on: loop, toggle: onLoop }}
        dense={landscape}
        className="mx-auto w-full max-w-[420px]"
      />
    </div>
  );

  const header = (
    <header className="relative flex shrink-0 items-center gap-2 px-2.5 pt-[calc(10px+var(--safe-top))] pb-2">
      <IconButton icon="keyboard_arrow_down" label={t("songs.close")} onClick={onClose} />
      <span className="min-w-0 flex-1 truncate text-center t-title-md">{song.title}</span>
      {song.timed && !wide ? (
        <IconButton icon="lyrics" label={t("songs.allText")} onClick={() => setAllText(true)} />
      ) : (
        <span className="size-11" />
      )}
    </header>
  );
  const picture = (
    <img
      src={ART.song}
      alt=""
      className={cn(
        "absolute inset-x-0 top-0 w-full object-cover transition-opacity",
        // Картка піднімає рядок на картинку — текст має лишитись читним.
        !wide && card && "opacity-30",
        song.timed ? "h-[46dvh]" : "h-[24dvh]",
        landscape ? "h-full opacity-30" : "mask-fade-b",
        wide && "h-[62dvh]",
      )}
    />
  );
  const list = (
    <CueList
      cues={song.lines}
      current={index}
      lang={song.lang}
      title={t("songs.text")}
      onPick={(c) => {
        setAllText(false);
        playback.seek(c.start);
        playback.play();
      }}
    />
  );

  return (
    <div className={cn("relative flex h-dvh", landscape && "fixed inset-0 z-50 bg-bg")}>
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {!video && picture}
        {header}
        {video && (
          <div
            className={cn(
              "relative shrink-0 self-center overflow-hidden",
              landscape ? "h-[112px] w-[200px]" : "aspect-video w-full max-w-[760px]",
            )}
          >
            {video}
          </div>
        )}
        <div
          className={cn(
            "relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5.5 py-3",
            song.timed && !video && !landscape && "justify-end",
            wide && "px-10",
          )}
        >
          {/* Порожнє місце над рядком — картинка; коли вміст вищий, воно зникає. */}
          {song.timed && !video && !landscape && <div className="min-h-[16dvh] flex-1" />}
          {song.timed && landscape && <div className="flex-1" />}
          {words}
          {!wide && !landscape && card}
        </div>
        <div className="relative shrink-0 px-5.5 pt-1 pb-[calc(16px+var(--safe-bottom))]">
          {transport}
        </div>
      </div>
      {landscape && card && (
        <aside className="w-[300px] shrink-0 overflow-y-auto bg-surface py-4 pr-[calc(16px+var(--safe-right))] pl-4">
          {card}
        </aside>
      )}
      {wide && (
        <aside
          className={cn(
            "flex shrink-0 flex-col gap-4 py-5 pr-6",
            layout === "expanded" ? "w-[400px]" : "w-[300px]",
          )}
        >
          {song.timed ? list : <div className="flex-1" />}
          {card}
        </aside>
      )}
      <Sheet
        open={allText}
        onOpenChange={setAllText}
        title={t("songs.allText")}
        closeLabel={t("common.close")}
      >
        <div className="flex max-h-[60dvh] flex-col">{list}</div>
      </Sheet>
    </div>
  );
}

function ExpressionCard({
  expression: e,
  onAdd,
}: {
  expression: Expression;
  onAdd: () => Promise<unknown>;
}) {
  const t = useT();
  const { words, refresh } = useSavedWords();
  const saved = words.has(e.text.toLowerCase());
  return (
    <section className="flex flex-col gap-3 rounded-lg bg-surface p-4">
      <div className="flex flex-col gap-1">
        <h3 className="t-title-lg break-words" lang="en">
          {e.text}
        </h3>
        <p className="t-title-md">{e.meaning}</p>
        {e.note && <p className="t-body-md text-on-surface-variant">{e.note}</p>}
      </div>
      {saved ? (
        <span className="flex min-h-11 items-center gap-2 t-label-lg text-accent">
          <Icon name="check" />
          {t("words.inCards")}
        </span>
      ) : (
        <BigButton onClick={() => void onAdd().then(refresh)}>{t("songs.addExpression")}</BigButton>
      )}
    </section>
  );
}
