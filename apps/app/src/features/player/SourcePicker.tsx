import { Button, Input } from "@study/ui";
import { useState } from "react";
import { platform } from "../../platform";
import { useT } from "../../shared/i18n";
import { isPlayableUrl, usePlayerSource } from "../../shared/media/sourceStore";
import { BigButton } from "../../shared/ui/Big";
import { FilePick } from "../../shared/ui/FilePick";
import { RecentList } from "./RecentList";
import { SubtitleSearch } from "./SubtitleSearch";
import { YouTubeCaptions } from "./YouTubeCaptions";

/** Вибір відео (файл або пряме посилання) і субтитрів (SRT / VTT / ASS). */
export function SourcePicker({
  subtitleLang,
  onReady,
}: {
  /** Мова субтитрів для автопошуку (мова курсу). */
  subtitleLang: string;
  onReady: () => void;
}) {
  const t = useT();
  const { video, subtitles, setVideoFile, setVideoUrl, setSubtitleText } = usePlayerSource();
  const [url, setUrl] = useState("");
  const [subError, setSubError] = useState(false);
  const urlValid = isPlayableUrl(url);

  async function onSubtitle(file: File) {
    const count = setSubtitleText(file.name, await file.text());
    setSubError(count === 0);
  }

  return (
    <div className="flex flex-col gap-8">
      <RecentList onOpen={onReady} />
      <section className="flex flex-col gap-3">
        <h2 className="t-title-lg">{t("player.source.video")}</h2>
        <FilePick
          accept="video/*,.mkv,.mp4,.webm,.m4v,.mov"
          icon="video_file"
          onFile={setVideoFile}
          picked={video ? { name: video.name } : null}
        >
          {t("player.source.pickVideo")}
        </FilePick>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (urlValid) setVideoUrl(url);
          }}
        >
          <Input
            icon="link"
            className="min-w-0 flex-1"
            type="url"
            inputMode="url"
            placeholder={t("player.source.urlPlaceholder")}
            aria-label={t("player.source.url")}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button type="submit" disabled={!urlValid}>
            {t("player.source.useUrl")}
          </Button>
        </form>
        {!video && <p className="t-body-md text-on-surface-variant">{t("player.source.later")}</p>}
      </section>
      {video && (
        <section className="flex flex-col gap-3">
          <h2 className="t-title-lg">{t("player.source.subtitles")}</h2>
          <FilePick
            accept=".srt,.vtt,.ass,.ssa,text/vtt"
            icon="subtitles"
            onFile={(file) => void onSubtitle(file)}
            picked={
              subtitles && {
                name: subtitles.name,
                detail: t("player.source.cues", { count: subtitles.cues.length }),
              }
            }
          >
            {t("player.source.pickSubtitles")}
          </FilePick>
          {subError && (
            <p className="t-body-md text-error" role="alert">
              {t("player.source.subtitlesInvalid")}
            </p>
          )}
          {video.kind === "youtube" && platform.youtube.available && (
            <YouTubeCaptions videoId={video.youtubeId} />
          )}
          {video.kind !== "youtube" && !subtitles && (
            <SubtitleSearch key={video.name} videoName={video.name} language={subtitleLang} />
          )}
        </section>
      )}
      {video && (
        <BigButton
          onClick={() => {
            usePlayerSource.getState().confirm();
            onReady();
          }}
        >
          {t("player.source.watch")}
        </BigButton>
      )}
    </div>
  );
}
