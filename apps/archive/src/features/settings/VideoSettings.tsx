import {
  ArrowsClockwise,
  ClipboardText,
  DownloadSimple,
  FileVideo,
  MonitorPlay,
  VideoCamera,
} from "@phosphor-icons/react";
import { VIDEO_HEIGHTS, type VideoMode } from "@study/inbox";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import type { ArchivePlatform, DownloaderTool } from "../../platform";
import { useArchive } from "../../shared/data";
import { installCommand, missingTools } from "../../shared/downloader";
import { Row, Section } from "../../shared/list";
import { OptionSheet } from "./OptionSheet";

const TOOLS: { id: DownloaderTool; name: string; custom: "customYtDlp" | "customFfmpeg" }[] = [
  { id: "ytDlp", name: "yt-dlp", custom: "customYtDlp" },
  { id: "ffmpeg", name: "ffmpeg", custom: "customFfmpeg" },
];

/** «Відео»: коли завантажувати, якість, а також yt-dlp — версія (Android) або програми (ПК). */
export function VideoSettings({ platform }: { platform: ArchivePlatform }) {
  const { t } = useI18n();
  const { prefs, setPrefs, activity } = useArchive();
  const host = platform.downloader;
  const [picking, setPicking] = useState<"mode" | "quality" | null>(null);
  const [status, setStatus] = useState(host.status);
  const [version, setVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const command = installCommand(status);
  const ready = command === null;

  useEffect(() => {
    let live = true;
    const fail = (e: unknown) => console.error("yt-dlp status", e);
    host.refresh().then((s) => live && setStatus(s), fail);
    return () => {
      live = false;
    };
  }, [host]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: інша програма — інша версія
  useEffect(() => {
    let live = true;
    setVersion(null);
    if (ready)
      host.version().then(
        (v) => live && setVersion(v),
        (e: unknown) =>
          live &&
          setNotice(t("settings.video.failed", { message: e instanceof Error ? e.message : "" })),
      );
    return () => {
      live = false;
    };
  }, [host, ready, status.ytDlp]);

  /** Одна дія із завантажувачем за раз; помилка — текстом під рядками. */
  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setNotice(t("settings.video.failed", { message }));
    } finally {
      setBusy(false);
    }
  };

  // На ПК мережа не буває «мобільною»: там лише «Завжди» і «Ніколи».
  const mode: VideoMode = !host.bundled && prefs.videoMode === "wifi" ? "always" : prefs.videoMode;
  const modes: { id: VideoMode; label: string }[] = [
    { id: "always", label: t("settings.video.always") },
    ...(host.bundled ? [{ id: "wifi" as const, label: t("settings.video.wifi") }] : []),
    { id: "off", label: t("settings.video.off") },
  ];
  const note = {
    always: host.bundled ? "settings.video.alwaysNote" : "settings.video.alwaysNoteDesktop",
    wifi: "settings.video.wifiNote",
    off: "settings.video.offNote",
  } as const;
  const versionText = version ? t("settings.video.version", { version }) : undefined;

  return (
    <Section title={t("settings.video")} description={t("settings.video.note")}>
      <Row
        icon={VideoCamera}
        title={t("settings.video.mode")}
        subtitle={t(note[mode])}
        value={modes.find((m) => m.id === mode)?.label}
        onClick={() => setPicking("mode")}
      />
      <Row
        icon={MonitorPlay}
        title={t("settings.video.quality")}
        value={t("settings.video.upTo", { height: prefs.videoHeight })}
        onClick={() => setPicking("quality")}
      />
      {host.bundled ? (
        <Row
          icon={ArrowsClockwise}
          title={t("settings.video.update")}
          subtitle={busy ? t("settings.video.updating") : versionText}
          disabled={busy || activity.running !== null}
          onClick={() => void act(async () => setVersion(await host.update()))}
        />
      ) : (
        <>
          {command && (
            <div className="px-page py-2">
              <div className="flex flex-col gap-3 rounded-lg bg-surface p-4">
                <p className="t-preview text-on-surface">
                  {t("settings.video.install", { tools: missingTools(status).join(", ") })}
                </p>
                <code className="t-preview break-words text-on-surface select-text">{command}</code>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void act(async () => {
                        await navigator.clipboard.writeText(command);
                        setNotice(t("item.copied"));
                      })
                    }
                    className="t-label flex min-h-11 items-center gap-2 rounded-full border border-outline-variant px-4 text-on-surface transition-state hover:bg-surface-high"
                  >
                    <ClipboardText size={20} aria-hidden />
                    {t("settings.video.copy")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act(async () => setStatus(await host.refresh()))}
                    className="t-label flex min-h-11 items-center gap-2 rounded-full px-4 text-on-surface-variant transition-state hover:text-on-surface disabled:opacity-40"
                  >
                    <ArrowsClockwise size={20} aria-hidden />
                    {t("settings.video.recheck")}
                  </button>
                </div>
              </div>
            </div>
          )}
          {TOOLS.map(({ id, name, custom }) => {
            const path = status[id];
            const value = !path
              ? t("settings.video.notFound")
              : status[custom]
                ? t("settings.video.custom")
                : t("settings.video.found");
            return (
              <div key={id} className="flex flex-col">
                <Row
                  icon={id === "ytDlp" ? DownloadSimple : FileVideo}
                  title={(id === "ytDlp" && versionText) || name}
                  subtitle={
                    <span className="break-all">{path ?? t("settings.video.pickHint")}</span>
                  }
                  value={value}
                  emphasizeValue={path !== null}
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      const s = await host.pick(id);
                      if (s) setStatus(s);
                    })
                  }
                />
                {status[custom] && (
                  <Row
                    icon={ArrowsClockwise}
                    title={t("settings.video.reset", { tool: name })}
                    disabled={busy}
                    onClick={() => void act(async () => setStatus(await host.resetPath(id)))}
                  />
                )}
              </div>
            );
          })}
        </>
      )}
      <p role="status" className="t-preview px-page text-on-surface-variant">
        {notice}
      </p>
      {picking === "mode" && (
        <OptionSheet
          title={t("settings.video.mode")}
          options={modes}
          selected={mode}
          onSelect={(videoMode) => setPrefs({ ...prefs, videoMode })}
          onClose={() => setPicking(null)}
        />
      )}
      {picking === "quality" && (
        <OptionSheet
          title={t("settings.video.quality")}
          options={VIDEO_HEIGHTS.map((h) => ({
            id: String(h),
            label: t("settings.video.upTo", { height: h }),
          }))}
          selected={String(prefs.videoHeight)}
          onSelect={(id) => {
            const videoHeight = VIDEO_HEIGHTS.find((h) => String(h) === id);
            if (videoHeight) setPrefs({ ...prefs, videoHeight });
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </Section>
  );
}
