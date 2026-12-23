import { type Cue, firstNewCues, formatTimecode } from "@study/core";
import { cn, IconButton, ScreenShell, Sheet, useLayoutClass, useShell } from "@study/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { platform } from "../../platform";
import { ensureAi } from "../../shared/ai/consent";
import { useLineTranslation } from "../../shared/ai/translateLines";
import type { WordContext } from "../../shared/cards/cards";
import { useT } from "../../shared/i18n";
import { CueList } from "../../shared/media/CueList";
import type { MediaController } from "../../shared/media/controller";
import { MediaView } from "../../shared/media/MediaView";
import { PlayControls } from "../../shared/media/PlayControls";
import { usePlayerSource } from "../../shared/media/sourceStore";
import { Timeline } from "../../shared/media/Timeline";
import { usePlayback } from "../../shared/media/usePlayback";
import { useSettings } from "../../shared/settings/store";
import { IconLink } from "../../shared/ui/ButtonLink";
import { ClickableText, type PickedWord } from "../../shared/words/ClickableText";
import { useWordStatuses } from "../../shared/words/store";
import { nextWords, WordCard } from "../../shared/words/WordCard";
import { PlayerMenu } from "./PlayerMenu";
import { SourcePicker } from "./SourcePicker";
import { StageOverlay } from "./StageOverlay";
import { useWatchProgress } from "./useWatchProgress";

const BACK = "/languages";
const EMPTY: never[] = [];

/** Плеєр для вивчення мов: вибір джерела → відео з клікабельними субтитрами (docs/SCREENS.md §2). */
export function PlayerScreen() {
  const t = useT();
  const video = usePlayerSource((s) => s.video);
  const [picking, setPicking] = useState(!video);

  if (picking || !video) {
    return (
      <ScreenShell
        primaryMaxWidth="reading"
        header={{
          title: t("player.title"),
          plain: true,
          large: true,
          back: <IconLink to={BACK} icon="arrow_back" label={t("common.back")} />,
        }}
        primary={<SourcePicker subtitleLang="en" onReady={() => setPicking(false)} />}
      />
    );
  }
  return <PlayerView onPickFiles={() => setPicking(true)} />;
}

interface Picked extends PickedWord {
  cueIndex: number;
}

function PlayerView({ onPickFiles }: { onPickFiles: () => void }) {
  const t = useT();
  const layout = useLayoutClass();
  const { setNavHidden } = useShell();
  const { video, subtitles, offsetMs, setOffset } = usePlayerSource();
  const cues: readonly Cue[] = subtitles?.cues ?? EMPTY;
  const [media, setMedia] = useState<MediaController | null>(null);
  const autopause = useSettings((s) => s.autopause);
  const setAutopause = useSettings((s) => s.setAutopause);
  const translate = useSettings((s) => s.lineTranslation);
  const setTranslate = useSettings((s) => s.setLineTranslation);
  const [loop, setLoop] = useState(false);
  const [rate, setRate] = useState(1);
  const [menu, setMenu] = useState(false);
  const playback = usePlayback(
    media,
    cues,
    offsetMs,
    loop ? "loop" : autopause ? "pause" : "continue",
  );
  const [selected, setSelected] = useState<Picked | null>(null);
  const pausedByTap = useRef(false);
  const fullscreen = useFullscreen(layout === "expanded" || layout === "medium");
  const watch = useWatchProgress(video, media, playback.playing);
  const phone = layout === "compact" || layout === "compact-landscape";
  const immersive = layout === "compact-landscape" || fullscreen.on;

  const texts = useMemo(() => cues.map((c) => c.text), [cues]);
  const statusOf = useWordStatuses(texts);
  const ticks = useMemo(
    () => firstNewCues(cues, statusOf).map((ms) => ms + offsetMs),
    [cues, statusOf, offsetMs],
  );

  useEffect(() => {
    setNavHidden(phone);
    return () => setNavHidden(false);
  }, [phone, setNavHidden]);
  useEffect(() => media?.setRate(rate), [media, rate]);

  // Підказка «Продовжено з …» зникає через 10 с.
  const [resumeNoteHidden, setResumeNoteHidden] = useState(false);
  useEffect(() => {
    setResumeNoteHidden(false);
    if (watch.resumedFromMs === null) return;
    const timer = setTimeout(() => setResumeNoteHidden(true), 10_000);
    return () => clearTimeout(timer);
  }, [watch.resumedFromMs]);

  // Відтворення знову пішло (кнопкою чи пробілом) — вибір слова знімається.
  useEffect(() => {
    if (playback.playing) {
      setSelected(null);
      pausedByTap.current = false;
    }
  }, [playback.playing]);

  // На паузі показуємо останню репліку, щоб у ній можна було натиснути слово.
  const shownIndex =
    selected?.cueIndex ??
    (playback.cueIndex >= 0 ? playback.cueIndex : playback.playing ? -1 : playback.lastCueIndex);
  const cue = shownIndex >= 0 ? cues[shownIndex] : undefined;
  const line = useLineTranslation(cues, shownIndex, translate);

  const onWord = useCallback(
    (word: PickedWord) => {
      if (playback.playing) {
        pausedByTap.current = true;
        playback.pause();
      }
      setSelected({ ...word, cueIndex: shownIndex });
    },
    [playback.playing, playback.pause, shownIndex],
  );

  const closeWord = useCallback(() => {
    setSelected(null);
    if (pausedByTap.current) playback.play();
    pausedByTap.current = false;
  }, [playback.play]);

  async function toggleTranslation() {
    if (translate) setTranslate(false);
    else if (await ensureAi()) setTranslate(true);
  }

  useHotkeys({
    toggle: playback.toggle,
    repeat: playback.repeat,
    step: playback.step,
    autopause: () => setAutopause(!useSettings.getState().autopause),
    fullscreen: fullscreen.available ? fullscreen.toggle : undefined,
    // Esc: спершу закрити картку слова, потім вийти з повного екрана.
    escape: () => {
      if (selected) closeWord();
      else if (fullscreen.on) fullscreen.set(false);
    },
  });

  const context = async (): Promise<WordContext> => ({
    surface: selected?.text ?? "",
    sentence: (cue?.text ?? "").replace(/\s*\n\s*/g, " "),
    translation: line.text ?? null,
    startMs: cue ? cue.start + offsetMs : undefined,
    endMs: cue ? cue.end + offsetMs : undefined,
    sourceKind: "video",
    sourceId: watch.episodeId,
    sourceTitle: video?.name ?? null,
    frame: (await media?.frame()) ?? null,
  });

  const backButton = <IconLink to={BACK} icon="arrow_back" label={t("common.back")} />;
  const menuButton = (
    <IconButton icon="tune" label={t("player.menu")} onClick={() => setMenu(true)} />
  );
  const fullscreenButton = fullscreen.available && (
    <IconButton
      icon={fullscreen.on ? "fullscreen_exit" : "fullscreen"}
      label={fullscreen.on ? t("player.fullscreenExit") : t("player.fullscreen")}
      onClick={fullscreen.toggle}
    />
  );

  const lineText = (size: string, center = false) => (
    <div className={cn("flex flex-col gap-1.5", center && "items-center text-center")}>
      {!subtitles ? (
        <p className="t-body-lg text-on-surface-variant">{t("player.noSubtitles")}</p>
      ) : cue ? (
        <>
          <ClickableText
            key={cue.index}
            text={cue.text}
            selected={selected?.cueIndex === cue.index ? selected.tokenIndex : null}
            onWord={onWord}
            statusOf={statusOf}
            className={size}
          />
          {translate && (
            <p className="min-h-6 t-body-lg text-on-surface-variant" aria-live="off">
              {line.error ? t(line.error) : (line.text ?? (line.loading ? "…" : ""))}
            </p>
          )}
        </>
      ) : (
        <p className={cn(size, "text-on-surface-muted")} aria-hidden="true">
          …
        </p>
      )}
    </div>
  );

  const notice = playback.error ? (
    <p className="t-body-md text-error" role="alert">
      {t("player.videoError")}
    </p>
  ) : playback.unlinked ? (
    <p className="t-body-md text-on-surface-variant" role="status">
      {t("player.youtubeUnlinked")}
    </p>
  ) : watch.resumedFromMs !== null && !resumeNoteHidden ? (
    <div className="flex items-center gap-3 t-body-md" role="status">
      <span className="text-on-surface-variant">
        {t("player.resumed", { time: formatTimecode(watch.resumedFromMs) })}
      </span>
      <button
        type="button"
        className="min-h-9 font-semibold touch:min-h-11"
        onClick={() => {
          watch.restart();
          setResumeNoteHidden(true);
        }}
      >
        {t("player.fromStart")}
      </button>
    </div>
  ) : null;

  const timeline = (
    <Timeline
      second={playback.second}
      duration={playback.duration}
      ticks={ticks}
      onSeek={playback.seek}
    />
  );
  const controls = (
    <PlayControls
      playback={playback}
      rate={rate}
      onRate={setRate}
      hasLines={cues.length > 0}
      dense={layout === "compact-landscape"}
      className="mx-auto w-full max-w-[420px]"
    />
  );
  const wordCard = selected && cue && (
    <WordCard
      word={{
        text: selected.text,
        norm: selected.norm,
        next: nextWords(cue.text, selected.tokenIndex),
        lang: "en",
      }}
      context={context}
      onClose={closeWord}
      className={layout === "compact-landscape" ? "bg-transparent p-0" : undefined}
    />
  );

  // Сцена з відео — завжди перша в тому самому місці дерева: поворот телефона чи повний екран
  // міняє лише класи, і відео грає далі, а не починається спочатку.
  const wide = !phone && !immersive;
  return (
    <div
      className={cn(
        immersive
          ? "fixed inset-0 z-50 flex bg-surface-lowest"
          : phone
            ? "flex h-dvh flex-col"
            : cn(
                "grid h-dvh",
                layout === "expanded"
                  ? "grid-cols-[minmax(0,1fr)_400px]"
                  : "grid-cols-[minmax(0,1fr)_300px]",
              ),
      )}
    >
      <div
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col",
          wide && "justify-center gap-4 px-6 py-5",
        )}
      >
        <div
          className={cn(
            "relative bg-surface-lowest",
            immersive
              ? "min-h-0 flex-1"
              : phone
                ? "aspect-video w-full shrink-0 pt-safe box-content"
                : "aspect-video max-h-[62dvh] w-full shrink overflow-hidden rounded-lg",
          )}
        >
          {video && (
            <MediaView
              source={video}
              title={video.name}
              onController={setMedia}
              onSurfaceClick={playback.toggle}
            />
          )}
          {immersive && (
            <StageOverlay
              variant={fullscreen.on ? "desktop" : "phone"}
              leading={fullscreen.on ? fullscreenButton : backButton}
              title={video?.name ?? ""}
              actions={menuButton}
              subtitle={
                subtitles
                  ? lineText(
                      fullscreen.on ? "t-subtitle-xl items-center" : "t-subtitle items-center",
                      true,
                    )
                  : null
              }
              controls={
                <>
                  {notice}
                  {timeline}
                  {controls}
                </>
              }
              playing={playback.playing}
              pinned={selected !== null}
              onSurfaceClick={playback.toggle}
            />
          )}
          {!immersive && (
            <div className="absolute top-(--safe-top) left-2 flex pt-2 *:bg-bg/60">
              {backButton}
            </div>
          )}
          {!immersive && (
            <div className="absolute top-(--safe-top) right-2 flex gap-1 pt-2 *:bg-bg/60">
              {fullscreenButton}
              {menuButton}
            </div>
          )}
        </div>
        {!immersive && phone && (
          <>
            <div className="shrink-0 px-5 pt-3">{timeline}</div>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-3">
              {notice}
              {lineText("t-subtitle")}
              {wordCard}
            </div>
            <div className="shrink-0 px-5 pt-2 pb-[calc(16px+var(--safe-bottom))]">{controls}</div>
          </>
        )}
        {wide && (
          <>
            {timeline}
            <div className="flex min-h-28 shrink-0 flex-col items-center justify-center gap-2">
              {notice}
              {lineText(
                layout === "expanded" ? "t-subtitle-xl items-center" : "t-subtitle items-center",
                true,
              )}
            </div>
            {controls}
          </>
        )}
      </div>
      {immersive && selected && (
        <aside
          className={cn(
            "shrink-0 overflow-y-auto bg-surface py-4 pl-4",
            fullscreen.on ? "w-[400px] pr-4" : "w-[300px] pr-[calc(16px+var(--safe-right))]",
          )}
        >
          {wordCard}
        </aside>
      )}
      {wide && (
        <aside className="flex min-h-0 flex-col gap-4 py-5 pr-6">
          <CueList
            cues={cues}
            current={shownIndex}
            offsetMs={offsetMs}
            onPick={(c) => {
              playback.seek(c.start + offsetMs);
              playback.play();
            }}
          />
          {wordCard}
        </aside>
      )}
      <Sheet
        open={menu}
        onOpenChange={setMenu}
        title={t("player.menu")}
        closeLabel={t("common.close")}
      >
        <PlayerMenu
          autopause={autopause}
          onAutopause={setAutopause}
          loop={loop}
          onLoop={setLoop}
          translate={translate}
          onTranslate={() => void toggleTranslation()}
          offsetMs={offsetMs}
          onOffset={setOffset}
          hasSubtitles={subtitles !== null}
          fullscreen={fullscreen.on}
          onPickFiles={() => {
            fullscreen.set(false);
            onPickFiles();
          }}
        />
      </Sheet>
    </div>
  );
}

/**
 * Повний екран плеєра на ПК: вікно Tauri / документ у браузері. Стан синхронізується
 * з системою (F11, Esc браузера); при виході з плеєра повний екран вимикається.
 */
function useFullscreen(available: boolean) {
  const [on, setOn] = useState(false);
  useEffect(() => platform.onFullscreenChange(setOn), []);
  useEffect(() => {
    if (!available) setOn(false);
  }, [available]);
  useEffect(() => () => void platform.setFullscreen(false), []);
  const set = useCallback((next: boolean) => {
    setOn(next); // одразу — навіть якщо система відмовила, сцена займе все вікно
    void platform.setFullscreen(next);
  }, []);
  const active = available && on;
  return {
    available,
    on: active,
    set,
    toggle: () => set(!active),
  };
}

/** Хоткеї плеєра (поза полями вводу): пробіл, ← / →, R, A, F, Esc. */
function useHotkeys(actions: {
  toggle: () => void;
  repeat: () => void;
  step: (d: 1 | -1) => void;
  autopause: () => void;
  fullscreen?: () => void;
  escape: () => void;
}) {
  const ref = useRef(actions);
  ref.current = actions;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable]") || e.repeat) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const a = ref.current;
      switch (e.key) {
        case " ":
          a.toggle();
          break;
        case "ArrowLeft":
          a.step(-1);
          break;
        case "ArrowRight":
          a.step(1);
          break;
        case "r":
        case "R":
        case "к":
        case "К":
          a.repeat();
          break;
        case "a":
        case "A":
        case "ф":
        case "Ф":
          a.autopause();
          break;
        case "f":
        case "F":
        case "а":
        case "А":
          if (!a.fullscreen) return;
          a.fullscreen();
          break;
        case "Escape":
          a.escape();
          return;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
