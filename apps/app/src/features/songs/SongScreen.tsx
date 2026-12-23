import { coverage, type LineNotes, tokenize } from "@study/core";
import { Skeleton, useLayoutClass, useShell } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { aiErrorKind } from "../../shared/ai/client";
import { ensureAi } from "../../shared/ai/consent";
import type { WordContext } from "../../shared/cards/cards";
import { useFileUrl } from "../../shared/data/useFileUrl";
import { DictionaryInstall } from "../../shared/dictionary/DictionaryInstall";
import { useDictionary } from "../../shared/dictionary/index";
import { type MessageKey, useT } from "../../shared/i18n";
import { htmlVideoController, type MediaController } from "../../shared/media/controller";
import { MediaView } from "../../shared/media/MediaView";
import type { VideoSource } from "../../shared/media/sourceStore";
import { type AfterCue, usePlayback } from "../../shared/media/usePlayback";
import { useSettings } from "../../shared/settings/store";
import {
  analyseSong,
  loadSong,
  patchSong,
  removeSong,
  type Song,
  youtubeOf,
} from "../../shared/songs/store";
import { useTimeLog } from "../../shared/stats/useTimeLog";
import { BigButton, BigLink } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { HeroScreen } from "../../shared/ui/HeroScreen";
import { NewWords } from "../../shared/words/NewWords";
import { type StatusOf, useWordStatuses } from "../../shared/words/store";
import { TextButton } from "../../shared/words/WordCard";
import { SongGaps } from "./SongGaps";
import { SongPlayer } from "./SongPlayer";

/** Пісня: перед слуханням → слухання з розбором → впиши пропущене. */
export function SongScreen({ songId }: { songId: string }) {
  const t = useT();
  const [song, setSong] = useState<Song | null | undefined>(undefined);
  useEffect(() => {
    loadSong(songId)
      .then((s) => {
        setSong(s);
        if (s) void patchSong(songId, { openedAt: Date.now() });
      })
      .catch(() => setSong(null));
  }, [songId]);

  if (song === undefined)
    return (
      <HeroScreen art="song" title="">
        <Skeleton className="h-40 w-full" />
      </HeroScreen>
    );
  if (!song)
    return (
      <HeroScreen art="song" title={t("songs.missing")}>
        <p className="t-body-lg text-on-surface-variant">{t("songs.missingHint")}</p>
        <BigLink to="/languages/song">{t("songs.add")}</BigLink>
      </HeroScreen>
    );
  return <SongView song={song} />;
}

type Stage = "before" | "listen" | "gaps";

function SongView({ song }: { song: Song }) {
  const layout = useLayoutClass();
  const { setNavHidden } = useShell();
  const [stage, setStage] = useState<Stage>("before");
  const [notes, setNotes] = useState<LineNotes[] | null>(song.notes);
  const [media, setMedia] = useState<MediaController | null>(null);
  const [loop, setLoop] = useState(false);
  const [rate, setRate] = useState(1);
  const after: AfterCue = stage === "gaps" ? "pause" : loop ? "loop" : "continue";
  const cues = song.timed ? song.lines : NO_LINES;
  const playback = usePlayback(media, cues, 0, after);
  useTimeLog("song", song.id, playback.playing);
  const texts = useMemo(() => song.lines.map((l) => l.text), [song.lines]);
  const statusOf = useWordStatuses(texts);

  const phone = layout === "compact" || layout === "compact-landscape";
  useEffect(() => {
    setNavHidden(phone && stage !== "before");
    return () => setNavHidden(false);
  }, [phone, stage, setNavHidden]);
  useEffect(() => media?.setRate(rate), [media, rate]);

  const saved = useRef(song.positionMs);
  const restored = useRef(false);
  useEffect(() => {
    if (playback.second > 0) saved.current = playback.second * 1000;
  }, [playback.second]);
  useEffect(
    () => () => {
      void patchSong(song.id, { positionMs: saved.current }).catch(() => undefined);
    },
    [song.id],
  );

  const start = (next: Stage) => {
    setStage(next);
    if (next !== "listen" || !media) return;
    if (!restored.current && song.positionMs > 5000) {
      const done = song.durationMs && song.positionMs > song.durationMs - 10_000;
      playback.seek(done ? 0 : song.positionMs);
    }
    restored.current = true;
    playback.play();
  };
  const back = () => {
    playback.pause();
    setStage("before");
  };

  const sound = <SongSound song={song} onController={setMedia} />;
  return (
    <>
      {/* Звук живе над екранами: перехід «перед → слухати» не обриває його. */}
      {!youtubeOf(song.audioRef) && sound}
      {stage === "before" ? (
        <Before
          song={song}
          notes={notes}
          onNotes={setNotes}
          texts={texts}
          statusOf={statusOf}
          canListen={song.audioRef !== null}
          canGaps={song.timed && song.audioRef?.startsWith("song:") === true}
          onStart={start}
        />
      ) : stage === "gaps" ? (
        <SongGaps
          song={song}
          notes={notes}
          statusOf={statusOf}
          playback={playback}
          rate={rate}
          onRate={setRate}
          onClose={back}
        />
      ) : (
        <SongPlayer
          song={song}
          notes={notes}
          statusOf={statusOf}
          playback={playback}
          rate={rate}
          onRate={setRate}
          loop={loop}
          onLoop={() => setLoop((v) => !v)}
          onClose={back}
          video={youtubeOf(song.audioRef) ? sound : null}
        />
      )}
    </>
  );
}

const NO_LINES: never[] = [];

/** Джерело звуку: файл цього пристрою або програвач YouTube (його мусить бути видно). */
function SongSound({
  song,
  onController,
}: {
  song: Song;
  onController: (c: MediaController | null) => void;
}) {
  const youtubeId = youtubeOf(song.audioRef);
  const url = useFileUrl(youtubeId ? null : song.audioRef);
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (!url || !audio.current) return;
    const controller = htmlVideoController(audio.current, url, false);
    onController(controller);
    return () => {
      controller.destroy();
      onController(null);
    };
  }, [url, onController]);
  const source = useMemo<VideoSource | null>(
    () =>
      youtubeId ? { kind: "youtube", youtubeId, start: 0, name: song.title, revoke: false } : null,
    [youtubeId, song.title],
  );
  if (source)
    return (
      <MediaView
        source={source}
        title={song.title}
        onController={onController}
        onSurfaceClick={() => undefined}
      />
    );
  // biome-ignore lint/a11y/useMediaCaption: текст пісні показує власний клікабельний рядок
  return <audio ref={audio} preload="metadata" />;
}

/** Перед піснею: наскільки вона знайома, нові слова, вислови. */
function Before({
  song,
  notes,
  onNotes,
  texts,
  statusOf,
  canListen,
  canGaps,
  onStart,
}: {
  song: Song;
  notes: LineNotes[] | null;
  onNotes: (n: LineNotes[]) => void;
  texts: readonly string[];
  statusOf: StatusOf;
  canListen: boolean;
  canGaps: boolean;
  onStart: (stage: Stage) => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const to = useSettings((s) => s.translationLang);
  const info = useDictionary((s) => s.info);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const cover = useMemo(() => coverage(texts, statusOf), [texts, statusOf]);
  const context = useCallback((norm: string) => lineContext(song, notes, norm), [song, notes]);

  async function analyse() {
    if (!(await ensureAi())) return;
    setBusy(true);
    setError(null);
    try {
      onNotes(await analyseSong(song, to));
    } catch (e) {
      setError(`ai.errors.${aiErrorKind(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const expressions = notes?.reduce((n, l) => n + l.expressions.length, 0) ?? 0;
  return (
    <HeroScreen
      art="song"
      title={t("nav.languages")}
      actions={<IconLink to="/languages" icon="close" label={t("common.back")} />}
    >
      <div className="flex flex-col gap-1.5">
        <h2 className="t-title-lg break-words">{song.title}</h2>
        <p className="t-body-md text-on-surface-variant">
          {[song.artist, info ? t("songs.known", { value: Math.round(cover.known * 100) }) : ""]
            .filter(Boolean)
            .join(", ")}
        </p>
      </div>
      <BigButton onClick={() => onStart("listen")}>
        {t(canListen ? "songs.listen" : "songs.read")}
      </BigButton>
      {canGaps && (
        <BigButton tone="quiet" onClick={() => onStart("gaps")}>
          {t("songs.gaps")}
        </BigButton>
      )}
      {!notes ? (
        <BigButton tone="quiet" disabled={busy} onClick={() => void analyse()}>
          {busy ? t("songs.analysing") : t("songs.analyse")}
        </BigButton>
      ) : (
        <p className="t-body-md text-on-surface-variant">
          {t("songs.analysed", { count: expressions })}
        </p>
      )}
      {error && (
        <p className="t-body-md text-error" role="alert">
          {t(error)}
        </p>
      )}
      {song.lang === "en" && info === null && <DictionaryInstall />}
      {song.lang === "en" && cover.fresh.length > 0 && (
        <section className="flex flex-col gap-1 pt-3">
          <h3 className="t-title-lg">{t("songs.newWords")}</h3>
          <NewWords fresh={cover.fresh} context={context} />
        </section>
      )}
      <TextButton
        className="self-start"
        onClick={() => {
          if (!window.confirm(t("songs.removeConfirm", { title: song.title }))) return;
          void removeSong(song).then(() => navigate({ to: "/languages" }));
        }}
      >
        {t("songs.remove")}
      </TextButton>
    </HeroScreen>
  );
}

/** Рядок, у якому слово трапилось уперше, — речення для картки. */
function lineContext(song: Song, notes: LineNotes[] | null, norm: string): WordContext {
  for (const line of song.lines) {
    const token = tokenize(line.text).find((tk) => tk.kind === "word" && tk.norm === norm);
    if (token) return songContext(song, notes, line.index, token.text);
  }
  return { surface: norm, sentence: norm };
}

export function songContext(
  song: Song,
  notes: LineNotes[] | null,
  index: number,
  surface: string,
): WordContext {
  const line = song.lines[index];
  return {
    surface,
    sentence: line?.text ?? surface,
    translation: notes?.[index]?.translation || null,
    startMs: song.timed ? line?.start : undefined,
    endMs: song.timed ? line?.end : undefined,
    sourceKind: "song",
    sourceId: song.id,
    sourceTitle: song.artist ? `${song.title}, ${song.artist}` : song.title,
  };
}
