import { parseYouTubeJson3 } from "@study/core";
import { Button, Chip, MetaLabel } from "@study/ui";
import { useEffect, useState } from "react";
import { type CaptionTrack, platform } from "../../platform";
import { useT } from "../../shared/i18n";
import { usePlayerSource } from "../../shared/media/sourceStore";

type State =
  | { kind: "idle" }
  | { kind: "needTool" }
  | { kind: "installing" }
  | { kind: "loading" }
  | { kind: "tracks"; tracks: CaptionTrack[]; fetching: string | null }
  | { kind: "error"; message: string };

const trackKey = (t: CaptionTrack) => `${t.lang}:${t.auto}`;

/**
 * Доріжки субтитрів YouTube через yt-dlp (ПК): «Знайти доріжки» → вибір мови → репліки
 * потрапляють у плеєр так само, як вибраний файл. yt-dlp завантажується за першої потреби.
 */
export function YouTubeCaptions({ videoId }: { videoId: string }) {
  const t = useT();
  const { youtube } = platform;
  const subtitles = usePlayerSource((s) => s.subtitles);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [version, setVersion] = useState<string | null>(null);

  // Інше відео — список доріжок застарів.
  // biome-ignore lint/correctness/useExhaustiveDependencies: скидання саме при зміні відео
  useEffect(() => setState({ kind: "idle" }), [videoId]);
  useEffect(() => {
    void platform.youtube
      .toolVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);

  const fail = (e: unknown) =>
    setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });

  async function find() {
    if (!(await youtube.toolVersion().catch(() => null))) {
      setState({ kind: "needTool" });
      return;
    }
    setState({ kind: "loading" });
    try {
      setState({ kind: "tracks", tracks: await youtube.captions(videoId), fetching: null });
    } catch (e) {
      fail(e);
    }
  }

  async function install(thenFind: boolean) {
    setState({ kind: "installing" });
    try {
      setVersion(await youtube.installTool());
      if (thenFind) await find();
      else setState({ kind: "idle" });
    } catch (e) {
      fail(e);
    }
  }

  async function pick(tracks: CaptionTrack[], track: CaptionTrack) {
    setState({ kind: "tracks", tracks, fetching: trackKey(track) });
    try {
      const cues = parseYouTubeJson3(await youtube.caption(videoId, track.lang, track.auto));
      const name = track.auto ? t("player.source.youtube.auto", { name: track.name }) : track.name;
      if (usePlayerSource.getState().setSubtitleCues(`YouTube · ${name}`, cues) === 0) {
        setState({ kind: "error", message: t("player.source.youtube.none") });
        return;
      }
      setState({ kind: "tracks", tracks, fetching: null });
    } catch (e) {
      fail(e);
    }
  }

  const busy = state.kind === "installing" || state.kind === "loading";
  const note =
    state.kind === "needTool"
      ? t("player.source.youtube.needTool")
      : state.kind === "installing"
        ? t("player.source.youtube.installing")
        : state.kind === "loading"
          ? t("player.source.youtube.loading")
          : state.kind === "tracks" && state.fetching
            ? t("player.source.youtube.fetching")
            : state.kind === "tracks" && state.tracks.length === 0
              ? t("player.source.youtube.none")
              : null;

  return (
    <div className="flex flex-col gap-3 rounded-md border border-outline-variant p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="t-title-md">{t("player.source.youtube.title")}</span>
        {version && <MetaLabel>{t("player.source.youtube.tool", { version })}</MetaLabel>}
      </div>
      {state.kind === "tracks" && state.tracks.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {state.tracks.map((track) => {
            const name = track.auto
              ? t("player.source.youtube.auto", { name: track.name })
              : track.name;
            return (
              <Chip
                key={trackKey(track)}
                label={name}
                selected={subtitles?.name === `YouTube · ${name}`}
                onClick={() => !state.fetching && pick(state.tracks, track)}
              />
            );
          })}
        </div>
      )}
      {note && (
        <p className="t-body-md text-on-surface-variant" role="status">
          {note}
        </p>
      )}
      {state.kind === "error" && (
        <p className="t-body-md text-error" role="alert">
          {t("player.source.youtube.error", { message: state.message })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {state.kind === "needTool" ? (
          <Button variant="primary" icon="download" onClick={() => install(true)}>
            {t("player.source.youtube.install")}
          </Button>
        ) : (
          state.kind !== "tracks" && (
            <Button variant="outline" icon="search" disabled={busy} onClick={find}>
              {t("player.source.youtube.find")}
            </Button>
          )
        )}
        {version && state.kind !== "installing" && (
          <Button variant="ghost" icon="update" onClick={() => install(false)}>
            {t("player.source.youtube.update")}
          </Button>
        )}
      </div>
    </div>
  );
}
