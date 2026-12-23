import { Button, Card, Icon, Input, MetaLabel } from "@study/ui";
import { type ChangeEvent, type ReactNode, useId, useState } from "react";
import { platform } from "../../platform";
import { useT } from "../../shared/i18n";
import { isPlayableUrl, usePlayerSource } from "../../shared/media/sourceStore";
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

  async function onSubtitle(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const count = setSubtitleText(file.name, await file.text());
    setSubError(count === 0);
  }

  return (
    <Card className="flex flex-col gap-6">
      <RecentList onOpen={onReady} />
      <section className="flex flex-col gap-3">
        <MetaLabel>{t("player.source.video")}</MetaLabel>
        <FileButton
          accept="video/*,.mkv,.mp4,.webm,.m4v,.mov"
          icon="video_file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) setVideoFile(file);
          }}
        >
          {t("player.source.pickVideo")}
        </FileButton>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (urlValid) setVideoUrl(url);
          }}
        >
          <Input
            icon="link"
            className="flex-1"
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
        {video && (
          <Picked icon={video.kind === "youtube" ? "smart_display" : "movie"} name={video.name} />
        )}
      </section>
      <section className="flex flex-col gap-3">
        <MetaLabel>{t("player.source.subtitles")}</MetaLabel>
        {video?.kind === "youtube" && platform.youtube.available && (
          <YouTubeCaptions videoId={video.youtubeId} />
        )}
        {video && video.kind !== "youtube" && (
          <SubtitleSearch key={video.name} videoName={video.name} language={subtitleLang} />
        )}
        <FileButton accept=".srt,.vtt,.ass,.ssa,text/vtt" icon="subtitles" onChange={onSubtitle}>
          {t("player.source.pickSubtitles")}
        </FileButton>
        {subtitles && (
          <Picked
            icon="subtitles"
            name={`${subtitles.name} · ${t("player.source.cues", { count: subtitles.cues.length })}`}
          />
        )}
        {subError && (
          <p className="t-body-md text-error" role="alert">
            {t("player.source.subtitlesInvalid")}
          </p>
        )}
      </section>
      <p className="t-body-md text-on-surface-variant">{t("player.source.later")}</p>
      <Button
        variant="primary"
        icon="play_arrow"
        disabled={!video}
        onClick={() => {
          usePlayerSource.getState().confirm();
          onReady();
        }}
        className="self-start"
      >
        {t("player.source.watch")}
      </Button>
    </Card>
  );
}

function Picked({ icon, name }: { icon: string; name: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2 t-body-md">
      <Icon name={icon} className="text-on-surface-variant" />
      <span className="truncate">{name}</span>
    </div>
  );
}

/** Кнопка вибору файлу: label + прихований input (доступно з клавіатури). */
function FileButton({
  accept,
  icon,
  onChange,
  children,
}: {
  accept: string;
  icon: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <input id={id} type="file" accept={accept} onChange={onChange} className="peer sr-only" />
      <label
        htmlFor={id}
        className="inline-flex h-9 touch:h-11 cursor-pointer items-center gap-2 rounded-md border border-outline-variant px-4 t-label-lg text-on-surface transition-state hover:border-outline hover:bg-surface-high peer-focus-visible:outline-2 peer-focus-visible:outline-on-surface"
      >
        <Icon name={icon} size={18} />
        {children}
      </label>
    </div>
  );
}
