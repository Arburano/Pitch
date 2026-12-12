import { strFromU8, unzipSync, type Zippable, zipSync } from "fflate";
import { basename, extension, join, type VaultFs } from "./fs";

/** Zip не є копією Share Archive (або пошкоджений). Текст показується користувачу як є. */
export class BackupFormatError extends Error {
  constructor() {
    super("This file is not a Share Archive backup.");
    this.name = "BackupFormatError";
  }
}

/** Копія в додатку збирається в пам'яті WebView, тож ліміт скромний; CLI на ПК має більший. */
export const BACKUP_LIMIT_APP = 500 * 1024 * 1024;
export const BACKUP_LIMIT_CLI = 2 * 1024 * 1024 * 1024;

/** Архів (або zip) завеликий для копії в пам'яті. */
export class BackupTooLargeError extends Error {
  constructor(
    readonly total: number,
    readonly limit: number,
  ) {
    super(`The archive is too big for a backup in memory: ${total} bytes, limit ${limit}.`);
    this.name = "BackupTooLargeError";
  }
}

export interface BackupOptions {
  /** Найбільший сумарний розмір файлів (створення) або zip (відновлення); типово `BACKUP_LIMIT_APP`. */
  maxBytes?: number;
}

/** `share-archive-YYYYMMDD-HHmm.zip` за місцевим часом пристрою. */
export function backupName(now: Date): string {
  const p = (n: number, len = 2) => String(n).padStart(len, "0");
  const date = `${p(now.getFullYear(), 4)}${p(now.getMonth() + 1)}${p(now.getDate())}`;
  return `share-archive-${date}-${p(now.getHours())}${p(now.getMinutes())}.zip`;
}

/** Файли, яких немає в копії: тимчасові, недокачані й кеші (їх же ігнорує `.stignore`). */
function skipInBackup(name: string): boolean {
  return name.endsWith(".tmp") || name.endsWith(".partial") || name === ".cache";
}

/** Уже стиснені формати не стискаємо вдруге. */
const STORED = new Set([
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

/** Відносні шляхи всіх файлів копії (рекурсивно). */
async function collect(fs: VaultFs, root: string, rel: string, out: string[]): Promise<void> {
  for (const e of await fs.list(rel === "" ? root : join(root, rel))) {
    if (skipInBackup(e.name)) continue;
    const path = rel === "" ? e.name : `${rel}/${e.name}`;
    if (e.isDir) await collect(fs, root, path, out);
    else out.push(path);
  }
}

/**
 * Zip усієї теки `Inbox/` (записи, файли, кошик, теми): шляхи відносні до `Inbox/`,
 * без `*.tmp`, `*.partial` і `.cache/`. Збирається в пам'яті.
 */
export async function createBackup(
  fs: VaultFs,
  root: string,
  options: BackupOptions = {},
): Promise<Uint8Array> {
  const limit = options.maxBytes ?? BACKUP_LIMIT_APP;
  const paths: string[] = [];
  await collect(fs, root, "", paths);
  // Розміри рахуються до читання: завеликий архів не потрапляє в пам'ять.
  let total = 0;
  for (const p of paths) total += await fs.size(join(root, p));
  if (total > limit) throw new BackupTooLargeError(total, limit);
  const files: Zippable = {};
  for (const p of paths) {
    files[p] = [await fs.readBytes(join(root, p)), { level: STORED.has(extension(p)) ? 0 : 6 }];
  }
  return zipSync(files);
}

/** Шлях із zip безпечний: відносний, без `..`, порожніх сегментів і літери диска. */
function safeEntry(name: string): boolean {
  if (name.startsWith("/") || name.includes("\\") || /^[a-zA-Z]:/.test(name)) return false;
  return name
    .split("/")
    .every((s, i, all) => s !== ".." && s !== "." && (s !== "" || i === all.length - 1));
}

/** Файли архіву за шляхами, відносними до `Inbox/` (корінь розпізнається за `items/` чи `projects/`). */
function openBackup(zip: Uint8Array): Map<string, Uint8Array> {
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(zip);
  } catch {
    throw new BackupFormatError();
  }
  // Те, що сама копія не пише (`*.tmp`, `*.partial`, `.cache/`), зі стороннього zip теж не відновлюється.
  const entries = Object.entries(raw).filter(
    ([n]) => !n.endsWith("/") && safeEntry(n) && !n.split("/").some(skipInBackup),
  );
  const has = (prefix: string) =>
    entries.some(([n]) => n.startsWith(`${prefix}items/`) || n.startsWith(`${prefix}projects/`));
  const prefix = has("") ? "" : has("Inbox/") ? "Inbox/" : null;
  if (prefix === null) throw new BackupFormatError();
  return new Map(
    entries.filter(([n]) => n.startsWith(prefix)).map(([n, d]) => [n.slice(prefix.length), d]),
  );
}

function jsonOf(data: Uint8Array | undefined): Record<string, unknown> | null {
  if (!data) return null;
  try {
    const j: unknown = JSON.parse(strFromU8(data));
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function writeNew(fs: VaultFs, path: string, data: Uint8Array): Promise<void> {
  await fs.mkdir(path.slice(0, path.lastIndexOf("/")));
  const tmp = `${path}.tmp`;
  await fs.writeBytes(tmp, data);
  await fs.rename(tmp, path);
}

/** Імена тек записів у `items/YYYY/MM/` і `trash/` (id запису = ім'я теки). */
async function existingIds(fs: VaultFs, root: string): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const d of await fs.list(join(root, "trash"))) if (d.isDir) ids.add(d.name);
  for (const y of await fs.list(join(root, "items"))) {
    if (!y.isDir) continue;
    for (const m of await fs.list(join(root, "items", y.name))) {
      if (!m.isDir) continue;
      for (const d of await fs.list(join(root, "items", y.name, m.name)))
        if (d.isDir) ids.add(d.name);
    }
  }
  return ids;
}

/**
 * Додає з копії те, чого в `root` немає, і ніколи нічого не перезаписує.
 * Запис пропускається, якщо така тека вже є або id уже є в `items/` чи `trash/`;
 * тема — якщо є файл із тим самим `id` (з `project.json`) чи ім'ям. Повертає кількість доданих записів.
 * Кидає `BackupFormatError`, якщо це не копія Share Archive; тоді нічого не змінено.
 */
export async function restoreBackup(
  fs: VaultFs,
  root: string,
  zip: Uint8Array,
  options: BackupOptions = {},
): Promise<number> {
  const limit = options.maxBytes ?? BACKUP_LIMIT_APP;
  if (zip.length > limit) throw new BackupTooLargeError(zip.length, limit);
  const files = openBackup(zip);
  const ids = await existingIds(fs, root);
  let added = 0;

  const itemDirs = [...files.keys()]
    .filter((p) => /^(items|trash)\/.+\/item\.json$/.test(p))
    .map((p) => p.slice(0, -"/item.json".length))
    .sort();
  for (const rel of itemDirs) {
    const id = String(jsonOf(files.get(`${rel}/item.json`))?.id ?? basename(rel));
    if (ids.has(id) || ids.has(basename(rel)) || (await fs.exists(join(root, rel)))) continue;
    for (const [path, data] of files) {
      if (path.startsWith(`${rel}/`) && !path.endsWith(".tmp"))
        await writeNew(fs, join(root, path), data);
    }
    ids.add(id);
    ids.add(basename(rel));
    added++;
  }

  // Теми зіставляються за id з project.json, а не за іменем файлу; існуюча тема не перезаписується.
  const projectIds = new Set<string>();
  const projectsDir = join(root, "projects");
  for (const f of await fs.list(projectsDir)) {
    if (f.isDir || !f.name.endsWith(".json")) continue;
    try {
      const j: unknown = JSON.parse(await fs.readText(join(projectsDir, f.name)));
      const id = (j as { id?: unknown } | null)?.id;
      if (typeof id === "string") projectIds.add(id);
    } catch {
      // Зламаний файл (напр. конфлікт синхронізації) не заважає відновленню інших тем.
    }
  }
  for (const [path, data] of files) {
    if (!/^projects\/[^/]+\.json$/.test(path)) continue;
    const id = jsonOf(data)?.id;
    const target = join(root, path);
    if ((typeof id === "string" && projectIds.has(id)) || (await fs.exists(target))) continue;
    await writeNew(fs, target, data);
    if (typeof id === "string") projectIds.add(id);
  }
  return added;
}
