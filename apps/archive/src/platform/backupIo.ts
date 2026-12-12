import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Потоковий zip у Rust (src-tauri/src/backup.rs). `files`/`names` — posix-шляхи відносно `root`. */
export interface BackupIo {
  writeZip(
    dest: string,
    root: string,
    files: string[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ bytes: number }>;
  listZip(path: string): Promise<{ name: string; size: number }[]>;
  /** `names` — записи zip як у `listZip`; кожен пишеться в root/(name без `stripPrefix`). */
  extractZip(path: string, root: string, names: string[], stripPrefix?: string): Promise<void>;
}

interface ProgressPayload {
  id: string;
  done: number;
  total: number;
}

let seq = 0;

/** Подія `backup-progress` (не частіше ~200 мс, `done`/`total` — кількість файлів) → `onProgress`. */
async function withProgress<T>(
  onProgress: ((done: number, total: number) => void) | undefined,
  run: (id: string | null) => Promise<T>,
): Promise<T> {
  if (!onProgress) return run(null);
  seq += 1;
  const id = `${Date.now()}-${seq}`;
  const unlisten = await listen<ProgressPayload>("backup-progress", (e) => {
    if (e.payload.id === id) onProgress(e.payload.done, e.payload.total);
  });
  try {
    return await run(id);
  } finally {
    unlisten();
  }
}

export const tauriBackupIo: BackupIo = {
  writeZip: (dest, root, files, onProgress) =>
    withProgress(onProgress, (id) =>
      invoke<{ bytes: number }>("backup_write_zip", { dest, root, files, id }),
    ),
  listZip: (path) => invoke<{ name: string; size: number }[]>("backup_list_zip", { path }),
  extractZip: (path, root, names, stripPrefix) =>
    invoke<void>("backup_extract_zip", {
      path,
      root,
      names,
      stripPrefix: stripPrefix ?? null,
      id: null,
    }),
};

/** Дозволити теку для копій на час роботи; повертає канонічний шлях. */
export const allowBackupDir = (path: string): Promise<string> =>
  invoke<string>("allow_backup_dir", { path });

/** `share-archive-*.zip` у дозволеній теці копій (для ротації). */
export const listBackupDir = (dir: string): Promise<{ name: string; size: number }[]> =>
  invoke<{ name: string; size: number }[]>("backup_list_dir", { dir });

/** Видалити стару копію `share-archive-*.zip` у дозволеній теці копій. */
export const deleteBackup = (path: string): Promise<void> =>
  invoke<void>("backup_delete", { path });
