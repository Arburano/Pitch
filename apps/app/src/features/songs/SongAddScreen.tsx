import { type Cue, classifyMediaUrl, parseLyrics, songFromFileName } from "@study/core";
import { findLyrics, type LyricsHit } from "@study/media-sources";
import { Input, ScreenShell } from "@study/ui";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import { platform } from "../../platform";
import { aiErrorKind, groq } from "../../shared/ai/client";
import { type MessageKey, useT } from "../../shared/i18n";
import { addSong, type NewSong } from "../../shared/songs/store";
import { BigButton } from "../../shared/ui/Big";
import { IconLink } from "../../shared/ui/ButtonLink";
import { FilePick } from "../../shared/ui/FilePick";
import { TextButton } from "../../shared/words/WordCard";

interface Found {
  lines: Cue[];
  timed: boolean;
  source: NewSong["source"];
  lang?: string;
}

/** Нова пісня: звук → назва → текст (LRCLIB, свій або розпізнаний). */
export function SongAddScreen() {
  const t = useT();
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [hits, setHits] = useState<LyricsHit[] | null>(null);
  const [own, setOwn] = useState<string | null>(null);
  const [busy, setBusy] = useState<"search" | "listen" | "save" | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const link = classifyMediaUrl(url);
  const youtubeId = link?.kind === "youtube" ? link.id : null;

  async function pickAudio(f: File) {
    setFile(f);
    const guess = songFromFileName(f.name);
    setTitle((v) => v || guess.title);
    setArtist((v) => v || guess.artist);
    setDurationMs(await audioDuration(f));
  }

  async function search() {
    setBusy("search");
    setError(null);
    setOwn(null);
    try {
      setHits(
        (
          await findLyrics((u, init) => platform.fetch(u, init), {
            title: title.trim(),
            artist: artist.trim(),
            durationSec: durationMs ? durationMs / 1000 : null,
          })
        ).slice(0, 5),
      );
    } catch {
      setError("songs.searchFailed");
    } finally {
      setBusy(null);
    }
  }

  async function listen() {
    if (!file) return;
    if (file.size > groq.maxBytes) {
      setError("songs.tooLarge");
      return;
    }
    setBusy("listen");
    setError(null);
    try {
      const out = await groq.transcribe({
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
      const lines = out.cues.map((c, index) => ({
        index,
        start: c.startMs,
        end: c.endMs,
        text: c.text,
      }));
      if (lines.length === 0) setError("songs.nothingHeard");
      else setFound({ lines, timed: true, source: "groq", lang: out.language });
    } catch (e) {
      setError(`ai.errors.${aiErrorKind(e)}`);
    } finally {
      setBusy(null);
    }
  }

  function take(text: string, source: NewSong["source"]) {
    const lyrics = parseLyrics(text);
    if (lyrics.lines.length === 0) {
      setError("songs.emptyText");
      return;
    }
    setError(null);
    setFound({ lines: lyrics.lines, timed: lyrics.timed, source });
    setTitle((v) => v || (lyrics.title ?? ""));
    setArtist((v) => v || (lyrics.artist ?? ""));
  }

  async function save() {
    if (!found) return;
    setBusy("save");
    try {
      const id = await addSong({
        title: title.trim() || t("songs.untitled"),
        artist: artist.trim(),
        lang: found.lang ?? "en",
        audio: file ?? (youtubeId ? { youtubeId } : null),
        durationMs,
        lines: found.lines,
        timed: found.timed,
        source: found.source,
      });
      void navigate({ to: "/languages/song/$songId", params: { songId: id }, replace: true });
    } catch {
      setError("songs.saveFailed");
      setBusy(null);
    }
  }

  const canSearch = title.trim() !== "" && busy === null;
  return (
    <ScreenShell
      primaryMaxWidth="reading"
      header={{
        title: t("songs.addTitle"),
        plain: true,
        large: true,
        back: <IconLink to="/languages" icon="arrow_back" label={t("common.back")} />,
      }}
      primary={
        <div className="flex flex-col gap-8">
          <section className="flex flex-col gap-3">
            <h2 className="t-title-lg">{t("songs.sound")}</h2>
            <FilePick
              accept="audio/*,.mp3,.m4a,.flac,.ogg,.opus,.wav"
              icon="music_note"
              onFile={(f) => void pickAudio(f)}
              picked={file && { name: file.name }}
            >
              {t("songs.pickAudio")}
            </FilePick>
            {!file && (
              <Input
                icon="smart_display"
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={t("songs.youtubeLink")}
                aria-label={t("songs.youtubeLink")}
              />
            )}
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="t-title-lg">{t("songs.name")}</h2>
            <Field label={t("songs.title")} value={title} onChange={setTitle} />
            <Field label={t("songs.artist")} value={artist} onChange={setArtist} />
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="t-title-lg">{t("songs.text")}</h2>
            {found ? (
              <Preview found={found} onReset={() => setFound(null)} />
            ) : (
              <>
                <BigButton
                  tone="quiet"
                  icon="search"
                  disabled={!canSearch}
                  onClick={() => void search()}
                >
                  {busy === "search" ? t("songs.searching") : t("songs.search")}
                </BigButton>
                {hits && hits.length === 0 && (
                  <p className="t-body-md text-on-surface-variant">{t("songs.noHits")}</p>
                )}
                {hits && hits.length > 0 && (
                  <ul className="flex flex-col gap-2">
                    {hits.map((h) => (
                      <li key={h.id}>
                        <button
                          type="button"
                          onClick={() => take(h.text, "lrclib")}
                          className="flex min-h-14 w-full flex-col justify-center rounded-btn bg-surface px-4.5 py-2.5 text-left transition-state mouse:hover:bg-surface-high"
                        >
                          <span className="truncate t-title-md">{h.title}</span>
                          <span className="truncate t-body-md text-on-surface-variant">
                            {[
                              h.artist,
                              h.durationSec ? clock(h.durationSec) : "",
                              t(h.timed ? "songs.timed" : "songs.untimed"),
                            ]
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {own === null ? (
                  <div className="flex flex-wrap gap-x-6">
                    <TextButton onClick={() => setOwn("")}>{t("songs.paste")}</TextButton>
                    {file && (
                      <TextButton disabled={busy !== null} onClick={() => void listen()}>
                        {busy === "listen" ? t("songs.listening") : t("songs.recognise")}
                      </TextButton>
                    )}
                  </div>
                ) : (
                  <>
                    <textarea
                      value={own}
                      onChange={(e) => setOwn(e.target.value)}
                      rows={8}
                      placeholder={t("songs.pasteHint")}
                      aria-label={t("songs.paste")}
                      className="w-full resize-y rounded-btn bg-surface p-4 t-body-lg outline-none placeholder:text-on-surface-muted focus-visible:outline-2 focus-visible:outline-accent"
                    />
                    <BigButton tone="quiet" disabled={!own.trim()} onClick={() => take(own, "own")}>
                      {t("songs.useText")}
                    </BigButton>
                  </>
                )}
                <p className="t-body-md text-on-surface-muted">{t("songs.textNote")}</p>
              </>
            )}
            {error && (
              <p className="t-body-md text-error" role="alert">
                {t(error)}
              </p>
            )}
          </section>
          {found && (
            <BigButton disabled={busy !== null} onClick={() => void save()}>
              {t("songs.save")}
            </BigButton>
          )}
        </div>
      }
    />
  );
}

const clock = (sec: number) =>
  `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

function Preview({ found, onReset }: { found: Found; onReset: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-2 rounded-btn bg-surface px-4.5 py-4">
      <p className="t-title-md">
        {t("songs.lines", { count: found.lines.length })}
        {", "}
        {t(found.timed ? "songs.timed" : "songs.untimed")}
      </p>
      <p className="line-clamp-4 whitespace-pre-line t-body-md text-on-surface-variant">
        {found.lines
          .slice(0, 4)
          .map((l) => l.text)
          .join("\n")}
      </p>
      {found.source === "groq" && (
        <p className="t-body-md text-on-surface-muted">{t("songs.recognisedNote")}</p>
      )}
      <TextButton className="self-start" onClick={onReset}>
        {t("songs.otherText")}
      </TextButton>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="t-body-md text-on-surface-variant">
        {label}
      </label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** Тривалість із заголовка файла; потрібна, щоб знайти текст саме цього запису. */
function audioDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (ms: number | null) => {
      URL.revokeObjectURL(url);
      resolve(ms);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () =>
      done(Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : null);
    audio.onerror = () => done(null);
    audio.src = url;
  });
}
