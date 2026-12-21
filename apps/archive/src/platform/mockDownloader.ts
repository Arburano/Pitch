import { YtDlpError } from "@study/inbox";
import { join, type VaultFs } from "@study/vault";
import type { DownloaderHost, DownloaderStatus } from "./downloader";

const FOUND: DownloaderStatus = {
  os: "linux",
  ytDlp: "/home/demo/.local/bin/yt-dlp",
  ffmpeg: "/usr/bin/ffmpeg",
  customYtDlp: false,
  customFfmpeg: false,
};

const SUBS = `WEBVTT

00:00:00.000 --> 00:00:04.000
Сьогодні розберемо, як планувати тиждень без перевантаження
`;

/** Стан фальшивого завантажувача: `localStorage["archive.mock.downloader"]` (для скріншотів). */
interface MockState extends Partial<DownloaderStatus> {
  bundled?: boolean;
  metered?: boolean;
  /** Скільки триває «завантаження», мс. */
  ms?: number;
}

function readState(): MockState {
  try {
    return JSON.parse(localStorage.getItem("archive.mock.downloader") ?? "{}") as MockState;
  } catch {
    return {};
  }
}

/** Браузер: «завантажує» демо-відео з прогресом, без мережі й без yt-dlp. */
export function mockDownloader(fs: VaultFs): DownloaderHost {
  const { bundled = false, metered = false, ms = 4000, ...rest } = readState();
  let status: DownloaderStatus = { ...FOUND, ...rest };
  let cancelled = false;
  return {
    bundled,
    get status() {
      return status;
    },
    get available() {
      return status.ytDlp !== null && status.ffmpeg !== null;
    },
    refresh: async () => status,
    version: async () => "2026.12.12",
    update: async () => "2026.12.12",
    cancel: async () => {
      cancelled = true;
    },
    async pick(tool) {
      const custom = tool === "ytDlp" ? "customYtDlp" : "customFfmpeg";
      status = { ...status, [tool]: `/opt/tools/${FOUND[tool]?.split("/").pop()}`, [custom]: true };
      return status;
    },
    async resetPath(tool) {
      const custom = tool === "ytDlp" ? "customYtDlp" : "customFfmpeg";
      status = { ...status, [tool]: FOUND[tool], [custom]: false };
      return status;
    },
    setLabels: async () => {},
    isMetered: async () => metered,
    async run(job) {
      cancelled = false;
      for (let p = 0; p <= 100; p += 5) {
        await new Promise((r) => setTimeout(r, ms / 20));
        if (cancelled) throw new YtDlpError("canceled", "Canceled");
        job.onProgress?.(p);
      }
      if (job.args.includes("-x")) {
        await fs.writeText(join(job.dir, "audio.mp3"), "demo");
        return { out: "" };
      }
      const info = {
        title: "Як планувати тиждень",
        uploader: "Демо-канал",
        description: "Три правила спокійного тижня.",
        duration: 754,
        language: "uk",
        extractor_key: "Youtube",
      };
      await fs.writeText(join(job.dir, "media.info.json"), JSON.stringify(info));
      await fs.writeText(join(job.dir, "subs.uk.vtt"), SUBS);
      if (!job.args.includes("--skip-download"))
        await fs.writeText(join(job.dir, "media.mp4"), "demo");
      return { out: "" };
    },
  };
}
