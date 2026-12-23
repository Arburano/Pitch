import type { HttpClient } from "@study/providers";
import {
  BACKUP_LIMIT_APP,
  type BackupIo,
  BackupTooLargeError,
  Vault,
  type VaultFs,
} from "@study/vault";
import { type DownloaderHost, tauriDownloader } from "./downloader";
import {
  isAndroid,
  type PickedFile,
  type PickedFiles,
  type ShareHost,
  tauriShareHost,
} from "./shareTarget";

/** Чи працюємо всередині Tauri (а не в браузері з mock-платформою). */
export const isTauri = (): boolean => "__TAURI_INTERNALS__" in globalThis;

/** Копії в теку на диску потоково (Rust-команди). У браузері (mock) немає — там копія скачується файлом. */
export interface BackupHost {
  readonly io: BackupIo;
  /** `Documents/ShareArchive/Backups` — дозволена завжди. */
  defaultDir(): Promise<string>;
  /** Дозволити іншу теку для копій на час роботи; повертає канонічний шлях. */
  allowDir(path: string): Promise<string>;
  /** `share-archive-*.zip` у теці (для ротації). */
  list(dir: string): Promise<{ name: string; size: number }[]>;
  /** Видалити стару копію `share-archive-*.zip`. */
  remove(path: string): Promise<void>;
  /** Діалог вибору `.zip` для відновлення; шлях або `null` — скасовано. */
  pickZip(): Promise<string | null>;
}

/** Усе, що Archive бере від хоста: тека архіву, файли, ключі, мережа. Tauri або mock у браузері. */
export interface ArchivePlatform {
  readonly mock: boolean;
  readonly fs: VaultFs;
  readonly http: HttpClient;
  /** Тека `Inbox/`, з якою працює застосунок зараз. */
  inboxPath(): Promise<string>;
  /** `Documents/ShareArchive/Inbox` — як у Flutter-версії. */
  defaultInboxPath(): Promise<string>;
  /** Зберегти обрану теку (null — повернутись до типової); повертає шлях, який тепер діє. */
  setInboxPath(path: string | null): Promise<string>;
  /** Системний діалог вибору теки; null — скасовано. */
  pickFolder(): Promise<string | null>;
  /** Системний діалог «зберегти як» для zip-копії; `false` — користувач скасував. */
  saveBackup(name: string, data: Uint8Array): Promise<boolean>;
  /** Діалог вибору `.zip`-копії; `null` — скасовано. */
  pickBackup(): Promise<Uint8Array | null>;
  /** Потокові копії в теку (Tauri); `null` — лише `saveBackup`/`pickBackup` у пам'яті (mock). */
  readonly backups: BackupHost | null;
  secrets: {
    get(key: SecretKey): Promise<string | null>;
    set(key: SecretKey, value: string | null): Promise<void>;
  };
  openUrl(url: string): Promise<void>;
  /** Відкрити файл системним застосунком (лише в теці архіву `Documents/ShareArchive`). */
  openPath(path: string): Promise<void>;
  /** URL локального файлу для `<img>`; у браузері файлів немає. */
  fileSrc(path: string): string | null;
  /** Android Share (плагін `share-target`); `supported: false` поза Android. */
  readonly share: ShareHost;
  /** Діалог «Додати файли»; `null`, де хост не вміє (Android — доки немає плагіна `storage`). */
  readonly pickFiles: (() => Promise<PickedFiles>) | null;
  /** yt-dlp: відео, субтитри й аудіо за посиланнями. */
  readonly downloader: DownloaderHost;
}

export type {
  DownloaderHost,
  DownloaderStatus,
  DownloaderTool,
  DownloadLabels,
} from "./downloader";

export type { PickedFile, PickedFiles, SharedFile, ShareHost, SharePayload } from "./shareTarget";

/** Ключі секретів (лише `secrets.json` у приватній теці застосунку, ніколи не в `Inbox/`). */
export type SecretKey =
  | "gemini.key"
  | "groq.key"
  | "keenable.key"
  | "telegram.url"
  | "telegram.key";

const INBOX_KEY = "archive.inboxPath";

let current: Promise<ArchivePlatform> | null = null;

export function platform(): Promise<ArchivePlatform> {
  current ??= isTauri() ? tauriPlatform() : import("./mock").then((m) => m.mockPlatform());
  return current;
}

/** URL локального файлу для `<img>` (asset-протокол Tauri) — синхронно, після `platform()`. */
let toSrc: ((path: string) => string) | null = null;
export function fileSrc(path: string): string | null {
  return toSrc ? toSrc(path) : null;
}

let mockVault: Promise<Vault> | null = null;

export async function openVault(): Promise<{
  vault: Vault;
  mock: boolean;
  platform: ArchivePlatform;
}> {
  const p = await platform();
  if (p.mock) {
    // Seed once: React StrictMode mounts twice, and both share the same in-memory fs.
    mockVault ??= import("./mock").then((m) => m.createMockVault(p.fs));
    return { vault: await mockVault, mock: true, platform: p };
  }
  const deviceKind = /Android|iPhone|iPad/.test(globalThis.navigator?.userAgent ?? "")
    ? "phone"
    : "pc";
  const root = (await p.inboxPath()).replace(/\\/g, "/");
  return { vault: new Vault(p.fs, root, { deviceKind }), mock: false, platform: p };
}

async function tauriPlatform(): Promise<ArchivePlatform> {
  const [{ tauriFs }, backupIo, core, path, http, dialog, opener] = await Promise.all([
    import("./tauriFs"),
    import("./backupIo"),
    import("@tauri-apps/api/core"),
    import("@tauri-apps/api/path"),
    import("@tauri-apps/plugin-http"),
    import("@tauri-apps/plugin-dialog"),
    import("@tauri-apps/plugin-opener"),
  ]);
  const { fetchClient } = await import("@study/providers");
  toSrc = core.convertFileSrc;
  const defaultInboxPath = async () => path.join(await path.documentDir(), "ShareArchive", "Inbox");
  // Обрана тека дозволяється в scope заново при кожному запуску.
  const saved = globalThis.localStorage?.getItem(INBOX_KEY);
  let inbox = saved
    ? await core.invoke<string>("allow_inbox", { path: saved }).catch(() => null)
    : null;
  return {
    mock: false,
    fs: tauriFs,
    http: fetchClient((url, init) => http.fetch(url, init)),
    inboxPath: async () => inbox ?? defaultInboxPath(),
    defaultInboxPath,
    async setInboxPath(p) {
      if (p === null) {
        globalThis.localStorage?.removeItem(INBOX_KEY);
        inbox = null;
        return defaultInboxPath();
      }
      inbox = await core.invoke<string>("allow_inbox", { path: p });
      globalThis.localStorage?.setItem(INBOX_KEY, inbox);
      return inbox;
    },
    async pickFolder() {
      const r = await dialog.open({ directory: true, multiple: false });
      return typeof r === "string" ? r : null;
    },
    // Діалоги dialog:save / dialog:open самі додають обраний файл у fs-scope (tauri-plugin-dialog 2.9).
    async saveBackup(name, data) {
      const path = await dialog.save({
        defaultPath: name,
        filters: [{ name: "Zip", extensions: ["zip"] }],
      });
      if (path === null) return false;
      await tauriFs.writeBytes(path, data);
      return true;
    },
    async pickBackup() {
      const path = await dialog.open({
        multiple: false,
        directory: false,
        filters: [{ name: "Zip", extensions: ["zip"] }],
      });
      if (typeof path !== "string") return null;
      // Розмір перевіряється до читання: великий zip не потрапляє в пам'ять WebView.
      const size = await tauriFs.size(path);
      if (size > BACKUP_LIMIT_APP) throw new BackupTooLargeError(size, BACKUP_LIMIT_APP);
      return tauriFs.readBytes(path);
    },
    backups: {
      io: backupIo.tauriBackupIo,
      defaultDir: async () => path.join(await path.documentDir(), "ShareArchive", "Backups"),
      allowDir: backupIo.allowBackupDir,
      list: backupIo.listBackupDir,
      remove: backupIo.deleteBackup,
      // Обраний файл плагін діалогу додає в fs-scope — Rust читає його потоково.
      async pickZip() {
        const r = await dialog.open({
          multiple: false,
          directory: false,
          filters: [{ name: "Zip", extensions: ["zip"] }],
        });
        return typeof r === "string" ? r : null;
      },
    },
    secrets: {
      get: (key) => core.invoke<string | null>("secret_get", { key }),
      set: (key, value) => core.invoke<void>("secret_set", { key, value }),
    },
    openUrl: (url) => opener.openUrl(url),
    openPath: (path) => opener.openPath(path),
    fileSrc: core.convertFileSrc,
    share: tauriShareHost(core),
    downloader: await tauriDownloader(core),
    // Android: системний пікер дає content://, які tauri-plugin-fs не читає.
    pickFiles: isAndroid()
      ? null
      : async () => {
          const r = await dialog.open({ multiple: true, directory: false });
          const paths = Array.isArray(r) ? r : typeof r === "string" ? [r] : [];
          const files: PickedFile[] = [];
          for (const path of paths) {
            const name = path.split(/[\\/]/).pop() ?? path;
            try {
              files.push({ path, name, size: await tauriFs.size(path) });
            } catch (e) {
              console.error(e);
            }
          }
          return { files, skipped: paths.length - files.length };
        },
  };
}
