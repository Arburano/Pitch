import { formatTimecode } from "@study/core";
import {
  Button,
  Card,
  IconButton,
  MetaLabel,
  ScreenShell,
  Sheet,
  useLayoutClass,
  useShell,
} from "@study/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { platform } from "../../platform";
import { useT } from "../../shared/i18n";
import { usePlayerSource } from "../../shared/media/sourceStore";
import { DEFAULT_SUBTITLE_POSITION, useSettings } from "../../shared/settings/store";
import { IconLink } from "../../shared/ui/ButtonLink";
import { Controls } from "./Controls";
import { MediaView } from "./MediaView";
import type { MediaController } from "./media";
import { SourcePicker } from "./SourcePicker";
import { StageOverlay } from "./StageOverlay";
import { type SelectedWord, SubtitleLine } from "./SubtitleLine";
import { usePlayback } from "./usePlayback";
import { useWatchProgress } from "./useWatchProgress";
import { WordInspector } from "./WordInspector";

const BACK = "/languages";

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

  return <PlayerView back={BACK} onPickFiles={() => setPicking(true)} />;
}

function PlayerView({ back, onPickFiles }: { back: string; onPickFiles: () => void }) {
  const t = useT();
  const layout = useLayoutClass();
  const { video, subtitles, offsetMs, setOffset } = usePlayerSource();
  const cues = subtitles?.cues ?? EMPTY;
  const [media, setMedia] = useState<MediaController | null>(null);
  const autopause = useSettings((s) => s.autopause);
  const setAutopause = useSettings((s) => s.setAutopause);
  const resetSubtitlePosition = useSettings((s) => s.setSubtitlePosition);
  const playback = usePlayback(media, cues, offsetMs, autopause);
  const [selected, setSelected] = useState<SelectedWord | null>(null);
  const pausedByTap = useRef(false);
  const fullscreen = useFullscreen(layout === "expanded" || layout === "medium");
  const watch = useWatchProgress(video, media, playback.playing);
  // Підказка «Продовжено з …» зникає через 10 с.
  const [resumeNoteHidden, setResumeNoteHidden] = useState(false);
  useEffect(() => {
    setResumeNoteHidden(false);
    if (watch.resumedFromMs === null) return;
    const timer = setTimeout(() => setResumeNoteHidden(true), 10_000);
    return () => clearTimeout(timer);
  }, [watch.resumedFromMs]);
  const resumeNote = resumeNoteHidden ? null : watch.resumedFromMs;

  // Відтворення знову пішло (кнопкою чи пробілом) — вибір слова знімається.
  useEffect(() => {
    if (playback.playing) {
      setSelected(null);
      pausedByTap.current = false;
    }
  }, [playback.playing]);

  const onWord = useCallback(
    (word: SelectedWord) => {
      if (playback.playing) {
        pausedByTap.current = true;
        playback.pause();
      }
      setSelected(word);
    },
    [playback.playing, playback.pause],
  );

  const resume = useCallback(() => {
    setSelected(null);
    playback.play();
  }, [playback.play]);

  const closeInspector = useCallback(() => {
    setSelected(null);
    if (pausedByTap.current) playback.play();
    pausedByTap.current = false;
  }, [playback.play]);

  useHotkeys({
    toggle: playback.toggle,
    repeat: playback.repeat,
    step: playback.step,
    autopause: () => setAutopause(!useSettings.getState().autopause),
    fullscreen: fullscreen.available ? fullscreen.toggle : undefined,
    // Esc: спершу закрити інспектор, потім вийти з повного екрана.
    escape: () => {
      if (selected) closeInspector();
      else if (fullscreen.on) fullscreen.set(false);
    },
  });

  // На паузі показуємо останню репліку, щоб у ній можна було натиснути слово.
  const shownIndex =
    selected?.cueIndex ??
    (playback.cueIndex >= 0 ? playback.cueIndex : playback.playing ? -1 : playback.lastCueIndex);
  const cue = shownIndex >= 0 ? cues[shownIndex] : undefined;
  const selectedCue = selected ? cues[selected.cueIndex] : undefined;
  const immersive = layout === "compact-landscape" || fullscreen.on;

  const videoEl = video ? (
    <MediaView
      source={video}
      title={video.name}
      onController={setMedia}
      onSurfaceClick={playback.toggle}
    />
  ) : null;

  const autopauseButton = (
    <Button
      variant="outline"
      icon={autopause ? "pause_circle" : "play_circle"}
      aria-pressed={autopause}
      onClick={() => setAutopause(!autopause)}
    >
      {autopause ? t("player.autopauseOn") : t("player.autopauseOff")}
    </Button>
  );

  const fullscreenButton = fullscreen.available && (
    <IconButton
      icon={fullscreen.on ? "fullscreen_exit" : "fullscreen"}
      label={fullscreen.on ? t("player.fullscreenExit") : t("player.fullscreen")}
      onClick={fullscreen.toggle}
    />
  );

  const subtitleBody = !subtitles ? (
    <p className="t-body-md text-on-surface-variant">{t("player.noSubtitles")}</p>
  ) : cue ? (
    <SubtitleLine
      key={cue.index}
      cue={cue}
      selected={selected}
      onWord={onWord}
      size={fullscreen.on ? "xl" : layout === "compact" ? "md" : "lg"}
    />
  ) : (
    <p className="t-body-md text-on-surface-muted" aria-hidden="true">
      …
    </p>
  );

  const inspector = (
    <WordInspector
      word={selected}
      cue={selectedCue}
      offsetMs={offsetMs}
      onRepeat={playback.repeat}
      onResume={resume}
      dense={layout === "compact" || layout === "compact-landscape"}
    />
  );

  const errorNote = playback.error ? (
    <p className="t-body-md text-error" role="alert">
      {t("player.videoError")}
    </p>
  ) : playback.unlinked ? (
    <p className="t-body-md text-on-surface-variant" role="status">
      {t("player.youtubeUnlinked")}
    </p>
  ) : resumeNote ? (
    <div className="flex flex-wrap items-center gap-3" role="status">
      <span className="t-body-md text-on-surface-variant">
        {t("player.resumed", { time: formatTimecode(resumeNote) })}
      </span>
      <Button
        variant="ghost"
        icon="restart_alt"
        onClick={() => {
          watch.restart();
          setResumeNoteHidden(true);
        }}
      >
        {t("player.fromStart")}
      </Button>
    </div>
  ) : null;

  const controls = (
    <Controls
      className={immersive ? undefined : layout === "compact" ? "px-4" : "px-4 pb-3"}
      playback={playback}
      offsetMs={offsetMs}
      onOffset={setOffset}
      hasSubtitles={Boolean(subtitles)}
    />
  );

  const overlay = immersive && (
    <StageOverlay
      variant={fullscreen.on ? "desktop" : "phone"}
      leading={
        fullscreen.on ? (
          <IconButton
            icon="fullscreen_exit"
            label={t("player.fullscreenExit")}
            onClick={fullscreen.toggle}
          />
        ) : (
          <IconLink to={back} icon="arrow_back" label={t("common.back")} />
        )
      }
      title={video?.name ?? ""}
      timecode={formatTimecode(playback.second * 1000)}
      actions={
        <>
          {fullscreen.on && (
            <IconButton
              icon="vertical_align_bottom"
              label={t("player.resetSubtitles")}
              onClick={() => resetSubtitlePosition(DEFAULT_SUBTITLE_POSITION)}
            />
          )}
          {autopauseButton}
        </>
      }
      subtitle={subtitles ? subtitleBody : null}
      inspector={selected ? inspector : null}
      onCloseInspector={closeInspector}
      controls={controls}
      error={errorNote}
      playing={playback.playing}
      onSurfaceClick={playback.toggle}
    />
  );

  if (layout === "compact-landscape") {
    return (
      <Immersive>
        <div className="absolute inset-0">{videoEl}</div>
        {overlay}
      </Immersive>
    );
  }

  const header = {
    title: video?.name ?? "",
    meta: formatTimecode(playback.second * 1000),
    back: <IconLink to={back} icon="arrow_back" label={t("common.back")} />,
    actions: (
      <>
        {autopauseButton}
        <IconButton icon="folder_open" label={t("player.changeFiles")} onClick={onPickFiles} />
      </>
    ),
  };

  const subtitleCard = (
    <div className="flex flex-col gap-3">
      <MetaLabel>{t("player.subtitlesHint")}</MetaLabel>
      <div className="min-h-16">{subtitleBody}</div>
    </div>
  );

  if (layout === "compact") {
    return (
      <ScreenShell
        immersive
        header={header}
        primary={
          <div className="flex flex-col gap-4">
            {/* Відео sticky вгорі; шторка інспектора не перекриває його */}
            <div className="sticky top-0 z-10 -mx-4 -mt-4 flex flex-col gap-2 bg-bg pb-2">
              <div className="aspect-video w-full">{videoEl}</div>
              {controls}
            </div>
            {errorNote}
            {subtitleCard}
            {/* Місце під шторкою: щоб субтитри можна було прокрутити над нею */}
            {selected && <div aria-hidden="true" className="h-[40dvh] shrink-0" />}
            <Sheet
              open={Boolean(selected)}
              onOpenChange={(open) => !open && closeInspector()}
              title={t("player.inspector.title")}
              closeLabel={t("common.close")}
              modal={false}
              size="half"
            >
              {inspector}
            </Sheet>
          </div>
        }
      />
    );
  }

  // ПК: та сама «сцена» стає fixed на весь екран — MediaView не перемонтовується,
  // тож YouTube / відео продовжують грати з того ж місця.
  return (
    <ScreenShell
      header={header}
      primary={
        <div className="flex flex-col gap-6">
          <Card className="flex flex-col gap-3 p-0! overflow-hidden">
            <div
              className={
                fullscreen.on
                  ? "fixed inset-0 z-50 bg-surface-lowest"
                  : "relative aspect-video w-full"
              }
            >
              {videoEl}
              {overlay}
            </div>
            {!fullscreen.on && (
              <div className="flex items-center gap-2 pr-2">
                <div className="min-w-0 flex-1">{controls}</div>
                {fullscreenButton}
              </div>
            )}
          </Card>
          {!fullscreen.on && errorNote}
          <Card>{subtitleCard}</Card>
        </div>
      }
      tertiary={<Card>{inspector}</Card>}
      tabs={{ tertiary: { label: t("player.inspector.title"), icon: "dictionary" } }}
    />
  );
}

const EMPTY: never[] = [];

/** Телефон горизонтально: відео на весь екран поверх навігації. */
function Immersive({ children }: { children: React.ReactNode }) {
  const { setNavHidden } = useShell();
  useEffect(() => {
    setNavHidden(true);
    return () => setNavHidden(false);
  }, [setNavHidden]);
  return <div className="fixed inset-0 z-30 bg-surface-lowest">{children}</div>;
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
