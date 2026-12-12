import { unzipSync, type Zippable, zipSync } from "fflate";
import { dirname, extension, join, type VaultFs } from "./fs";

/**
 * Запис і читання zip-копії. TS вирішує, які файли брати й що відновлювати; IO лише пакує
 * й розпаковує. Реалізації: `memoryBackupIo` (fflate у пам'яті: mock, тести, додаток без Rust),
 * `nodeBackupIo` (потоковий, CLI) і Rust-команди в додатку (крейт `zip`).
 * `files` — posix-шляхи відносно `root` (тека `Inbox/`); імена в zip — ті самі шляхи.
 * `extractZip`: `names` — імена записів zip як у `listZip`; кожен пишеться в
 * `root/(name без stripPrefix)` через `.partial` → rename, наявні файли пропускаються.
 * `writeZip` не перезаписує наявний `dest`.
 */
export interface BackupIo {
  writeZip(
    dest: string,
    root: string,
    files: string[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ bytes: number }>;
  listZip(path: string): Promise<{ name: string; size: number }[]>;
  extractZip(path: string, root: string, names: string[], stripPrefix?: string): Promise<void>;
}

/** Копія в додатку без Rust збирається в пам'яті WebView, тож ліміт скромний; CLI на ПК має більший. */
export const BACKUP_LIMIT_APP = 500 * 1024 * 1024;
export const BACKUP_LIMIT_CLI = 2 * 1024 * 1024 * 1024;

/** Копія більша за дозволене (`policy.maxBytes` або ліміт IO в пам'яті). */
export class BackupTooLargeError extends Error {
  constructor(
    readonly total: number,
    readonly limit: number,
  ) {
    super(`The backup is too big: ${total} bytes, limit ${limit}.`);
    this.name = "BackupTooLargeError";
  }
}

/** Файл копії з таким ім'ям уже є; копії ніколи не перезаписуються. */
export class BackupExistsError extends Error {
  constructor(readonly path: string) {
    super(`A backup already exists at ${path}.`);
    this.name = "BackupExistsError";
  }
}

/** Імена, яких немає в копії: тимчасові, недокачані й кеші (їх же ігнорує `.stignore`). */
export function skipInBackup(name: string): boolean {
  return name.endsWith(".tmp") || name.endsWith(".partial") || name === ".cache";
}

/** Шлях із zip безпечний: відносний, без `..`, `.`, порожніх сегментів і літери диска. */
export function safeEntry(name: string): boolean {
  if (name === "" || name.startsWith("/") || name.includes("\\") || /^[a-zA-Z]:/.test(name))
    return false;
  return name.split("/").every((s) => s !== ".." && s !== "." && s !== "");
}

/** Уже стиснені формати не стискаємо вдруге. */
export const STORED_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".heic",
  ".mp4",
  ".mov",
  ".webm",
  ".mkv",
  ".mp3",
  ".m4a",
  ".ogg",
  ".opus",
  ".zip",
  ".docx",
  ".epub",
]);

export function storedInZip(path: string): boolean {
  return STORED_EXTENSIONS.has(extension(path));
}

/** Усі файли `root` рекурсивно з розмірами, без `*.tmp`, `*.partial` і `.cache/`. */
export async function listBackupFiles(
  fs: VaultFs,
  root: string,
): Promise<{ path: string; size: number }[]> {
  const out: { path: string; size: number }[] = [];
  const walk = async (rel: string): Promise<void> => {
    for (const e of await fs.list(rel === "" ? root : join(root, rel))) {
      if (skipInBackup(e.name)) continue;
      const path = rel === "" ? e.name : `${rel}/${e.name}`;
      if (e.isDir) await walk(path);
      else out.push({ path, size: await fs.size(join(root, path)) });
    }
  };
  await walk("");
  return out;
}

/** Zip у пам'яті з файлів `root`; розміри перевіряються до читання. */
export async function zipInMemory(
  fs: VaultFs,
  root: string,
  files: string[],
  maxBytes: number | null,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  if (maxBytes !== null) {
    let total = 0;
    for (const p of files) total += await fs.size(join(root, p));
    if (total > maxBytes) throw new BackupTooLargeError(total, maxBytes);
  }
  const data: Zippable = {};
  let done = 0;
  for (const p of files) {
    data[p] = [await fs.readBytes(join(root, p)), { level: storedInZip(p) ? 0 : 6 }];
    onProgress?.(++done, files.length);
  }
  return zipSync(data);
}

/** Зміст zip у пам'яті без розпакування. */
export function listZipBytes(zip: Uint8Array): { name: string; size: number }[] {
  const out: { name: string; size: number }[] = [];
  unzipSync(zip, {
    filter: (f) => {
      out.push({ name: f.name, size: f.originalSize });
      return false;
    },
  });
  return out;
}

/**
 * Розпаковує обрані записи zip у `root`, як Rust-команда: кожен файл — через `<file>.partial`
 * і rename, наявні файли пропускаються (нічого не перезаписується), небезпечні імена ігноруються.
 * `stripPrefix` знімається з імені перед записом (сторонній zip із текою `Inbox/`).
 */
export async function extractZipBytes(
  fs: VaultFs,
  zip: Uint8Array,
  root: string,
  names: string[],
  stripPrefix = "",
): Promise<void> {
  const wanted = new Set(
    names.filter((n) => n.startsWith(stripPrefix) && safeEntry(n.slice(stripPrefix.length))),
  );
  const files = unzipSync(zip, { filter: (f) => wanted.has(f.name) });
  for (const [name, data] of Object.entries(files)) {
    const target = join(root, name.slice(stripPrefix.length));
    if (await fs.exists(target)) continue;
    await fs.mkdir(dirname(target));
    const partial = `${target}.partial`;
    await fs.writeBytes(partial, data);
    await fs.rename(partial, target);
  }
}

/**
 * `BackupIo` на fflate у пам'яті поверх `VaultFs`: mock-платформа, тести, запасний шлях.
 * Має власний ліміт (`maxBytes`, типово `BACKUP_LIMIT_APP`; `null` — без ліміту) і на запис, і на читання zip.
 */
export function memoryBackupIo(fs: VaultFs, options: { maxBytes?: number | null } = {}): BackupIo {
  const limit = options.maxBytes === undefined ? BACKUP_LIMIT_APP : options.maxBytes;
  const read = async (path: string): Promise<Uint8Array> => {
    const size = await fs.size(path);
    if (limit !== null && size > limit) throw new BackupTooLargeError(size, limit);
    return fs.readBytes(path);
  };
  return {
    async writeZip(dest, root, files, onProgress) {
      if (await fs.exists(dest)) throw new BackupExistsError(dest);
      const zip = await zipInMemory(fs, root, files, limit, onProgress);
      await fs.mkdir(dirname(dest));
      const partial = `${dest}.partial`;
      await fs.writeBytes(partial, zip);
      if (await fs.exists(dest)) {
        await fs.remove(partial);
        throw new BackupExistsError(dest);
      }
      await fs.rename(partial, dest);
      return { bytes: zip.length };
    },
    listZip: async (path) => listZipBytes(await read(path)),
    extractZip: async (path, root, names, stripPrefix) =>
      extractZipBytes(fs, await read(path), root, names, stripPrefix),
  };
}
