import { YtDlpError, type YtDlpErrorCode, type YtDlpHost, type YtDlpJob } from "@study/inbox";
import { isAndroid } from "./shareTarget";

/** Що встановлено: шляхи на ПК, `"bundled"` на Android, `null` — програми немає. */
export interface DownloaderStatus {
  os: "android" | "linux" | "macos" | "windows" | (string & {});
  ytDlp: string | null;
  ffmpeg: string | null;
  /** Програму вказав власник (а не знайдено в PATH). */
  customYtDlp: boolean;
  customFfmpeg: boolean;
}

export type DownloaderTool = "ytDlp" | "ffmpeg";

/** Тексти сповіщення про завантаження (Android). */
export interface DownloadLabels {
  channel: string;
  title: string;
  cancel: string;
}

/** yt-dlp на цьому пристрої: плагін `lifeos-ytdlp` або mock. */
export interface DownloaderHost extends YtDlpHost {
  /** yt-dlp і ffmpeg входять у застосунок (Android): шляхів немає, оновлення — з налаштувань. */
  readonly bundled: boolean;
  /** Останній відомий стан; оновлюється через `refresh`, `pick`, `resetPath`. */
  readonly status: DownloaderStatus;
  refresh(): Promise<DownloaderStatus>;
  version(): Promise<string>;
  /** Оновити yt-dlp (лише `bundled`); повертає нову версію. */
  update(): Promise<string>;
  /** Зупинити завантаження, що йде зараз. */
  cancel(): Promise<void>;
  /** Системний діалог вибору програми (ПК); `null` — скасовано. */
  pick(tool: DownloaderTool): Promise<DownloaderStatus | null>;
  /** Повернутися до програми з PATH. */
  resetPath(tool: DownloaderTool): Promise<DownloaderStatus>;
  setLabels(labels: DownloadLabels): Promise<void>;
}

const CODES: readonly string[] = ["ytdlp", "canceled", "timeout", "missing", "init", "invalid"];

/** Помилка плагіна `{code, message}` (Rust і Kotlin однаково) або рядок від Tauri → `YtDlpError`. */
export function toYtDlpError(e: unknown): YtDlpError {
  if (typeof e === "object" && e !== null && "message" in e) {
    const code = String((e as { code?: unknown }).code);
    return new YtDlpError(
      CODES.includes(code) ? (code as YtDlpErrorCode) : "init",
      String((e as { message: unknown }).message),
    );
  }
  return new YtDlpError("init", String(e));
}

const NOTHING: DownloaderStatus = {
  os: "",
  ytDlp: null,
  ffmpeg: null,
  customYtDlp: false,
  customFfmpeg: false,
};
const ASKED = "archive.downloads.asked";

type Core = typeof import("@tauri-apps/api/core");

/** Адаптер плагіна `lifeos-ytdlp` (Tauri). */
export async function tauriDownloader(core: Core): Promise<DownloaderHost> {
  let status = NOTHING;
  let seq = 0;
  const bundled = isAndroid();
  const call = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
    try {
      return await core.invoke<T>(`plugin:lifeos-ytdlp|${command}`, args);
    } catch (e) {
      throw toYtDlpError(e);
    }
  };
  const keep = (s: DownloaderStatus) => {
    status = s;
    return s;
  };
  const host: DownloaderHost = {
    bundled,
    get status() {
      return status;
    },
    get available() {
      return status.ytDlp !== null && status.ffmpeg !== null;
    },
    refresh: async () => keep(await call<DownloaderStatus>("status")),
    version: async () => (await call<{ version: string }>("version")).version,
    update: async () => (await call<{ version: string }>("update")).version,
    cancel: () => call<void>("cancel"),
    async pick(tool) {
      const s = await call<DownloaderStatus | null>("pick", { tool });
      return s && keep(s);
    },
    resetPath: async (tool) => keep(await call<DownloaderStatus>("reset_path", { tool })),
    setLabels: (labels) => call<void>("configure", { ...labels }),
    isMetered: async () => (await call<{ metered: boolean }>("is_metered")).metered,
    async run(job: YtDlpJob) {
      // Дозвіл на сповіщення питаємо раз, перед першим завантаженням; на відповідь не чекаємо.
      if (bundled && globalThis.localStorage?.getItem(ASKED) !== "1") {
        globalThis.localStorage?.setItem(ASKED, "1");
        void call("request_permission").catch((e: unknown) => console.warn(e));
      }
      const onProgress = new core.Channel<{ percent: number }>();
      onProgress.onmessage = (m) => job.onProgress?.(m.percent);
      seq += 1;
      return call<{ out: string }>("run", {
        id: `${Date.now()}-${seq}`,
        ...job.source,
        dir: job.dir,
        args: job.args,
        onProgress,
      });
    },
  };
  // Сторінку перезавантажено, а старе завантаження ще йде: його результат уже нікому забрати.
  await host.cancel().catch((e: unknown) => console.error(e));
  await host.refresh().catch((e: unknown) => console.error(e));
  return host;
}
