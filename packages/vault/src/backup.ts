import {
  BACKUP_LIMIT_APP,
  type BackupIo,
  BackupTooLargeError,
  extractZipBytes,
  listBackupFiles,
  listZipBytes,
  safeEntry,
  skipInBackup,
  zipInMemory,
} from "./backupIo";
import type { BackupPlan } from "./backupPolicy";
import { basename, join, type VaultFs } from "./fs";

export {
  BACKUP_LIMIT_APP,
  BACKUP_LIMIT_CLI,
  type BackupIo,
  BackupTooLargeError,
  memoryBackupIo,
} from "./backupIo";

/** Zip не є копією Share Archive (або пошкоджений). Текст показується користувачу як є. */
export class BackupFormatError extends Error {
  constructor() {
    super("This file is not a Share Archive backup.");
    this.name = "BackupFormatError";
  }
}

export interface BackupOptions {
  /** Ліміт копії в пам'яті (сума файлів або розмір zip); типово `BACKUP_LIMIT_APP`. */
  maxBytes?: number;
}

/**
 * `share-archive-YYYYMMDD-HHmm.zip` за місцевим часом пристрою (формат Share Archive);
 * з `seconds` — `…-HHmmss.zip`, щоб дві копії за одну хвилину не мали однакового імені.
 */
export function backupName(now: Date, options: { seconds?: boolean } = {}): string {
  const p = (n: number, len = 2) => String(n).padStart(len, "0");
  const date = `${p(now.getFullYear(), 4)}${p(now.getMonth() + 1)}${p(now.getDate())}`;
  const time = `${p(now.getHours())}${p(now.getMinutes())}${options.seconds ? p(now.getSeconds()) : ""}`;
  return `share-archive-${date}-${time}.zip`;
}

/**
 * Пише копію за планом (`planBackup`) через `io`. Кидає `BackupTooLargeError`, якщо план
 * більший за `policy.maxBytes`; тоді нічого не пишеться.
 */
export async function writeBackup(
  io: BackupIo,
  root: string,
  dest: string,
  plan: BackupPlan,
  onProgress?: (done: number, total: number) => void,
): Promise<{ bytes: number }> {
  if (plan.tooLarge) throw new BackupTooLargeError(plan.tooLarge.total, plan.tooLarge.limit);
  return io.writeZip(dest, root, plan.files, onProgress);
}

/**
 * Zip усієї теки `Inbox/` у пам'яті (без політики): шляхи відносні до `Inbox/`,
 * без `*.tmp`, `*.partial` і `.cache/`. Для великих архівів — `writeBackup` з потоковим IO.
 */
export async function createBackup(
  fs: VaultFs,
  root: string,
  options: BackupOptions = {},
): Promise<Uint8Array> {
  const files = (await listBackupFiles(fs, root)).map((f) => f.path);
  return zipInMemory(fs, root, files, options.maxBytes ?? BACKUP_LIMIT_APP);
}

function jsonOf(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  try {
    const j: unknown = JSON.parse(text);
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function readJson(fs: VaultFs, path: string): Promise<Record<string, unknown> | null> {
  return jsonOf(await fs.readText(path).catch(() => null));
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

/** Корінь копії в zip: `""` (наші копії) або `Inbox/` (сторонні zip теки); `null` — не копія. */
function archivePrefix(names: string[]): string | null {
  const has = (prefix: string) =>
    names.some((n) => n.startsWith(`${prefix}items/`) || n.startsWith(`${prefix}projects/`));
  return has("") ? "" : has("Inbox/") ? "Inbox/" : null;
}

/** Імена, які відновлення взагалі розглядає: файли, без zip-slip, `.tmp`, `.partial`, `.cache/`. */
function restorable(names: string[]): string[] {
  return names.filter((n) => !n.endsWith("/") && safeEntry(n) && !n.split("/").some(skipInBackup));
}

/**
 * Додає з копії те, чого в `root` немає, і ніколи нічого не перезаписує:
 * `listZip` → вибір у TS (лише відсутнє, без zip-slip, `.tmp`, `.partial`, `.cache/`) →
 * `extractZip(zipPath, root, імена в zip, префікс)` прямо в `Inbox/` (IO знімає префікс,
 * пише кожен файл через `.partial` і пропускає наявні). Корінь копії — верхній рівень zip або
 * тека `Inbox/` усередині (docs/port/fixtures/ui-trash-backup.json, `zipRootDetection`). Запис пропускається, якщо його тека вже є або ім'я теки (id) є в `items/`
 * чи `trash/`; тема — якщо є файл із тим самим ім'ям. Після розпакування щойно створені запис чи
 * тема, чий `id` з JSON уже є в архіві під іншим ім'ям, видаляються. Повертає кількість доданих
 * записів. Не копія Share Archive → `BackupFormatError`, нічого не змінено.
 */
export async function restoreBackupWith(
  fs: VaultFs,
  root: string,
  io: BackupIo,
  zipPath: string,
): Promise<number> {
  let listed: { name: string; size: number }[];
  try {
    listed = await io.listZip(zipPath);
  } catch (e) {
    if (e instanceof BackupTooLargeError) throw e;
    throw new BackupFormatError();
  }
  const prefix = archivePrefix(restorable(listed.map((e) => e.name)));
  if (prefix === null) throw new BackupFormatError();
  // Рішення приймаються на шляхах без префікса; zip-slip перевіряється вже після його зняття.
  const rels = restorable(
    listed.filter((e) => e.name.startsWith(prefix)).map((e) => e.name.slice(prefix.length)),
  );

  const ids = await existingIds(fs, root);
  const itemDirs = rels
    .filter((p) => /^(items|trash)\/.+\/item\.json$/.test(p))
    .map((p) => p.slice(0, -"/item.json".length))
    .sort();
  const candidates: string[] = [];
  for (const rel of itemDirs) {
    if (ids.has(basename(rel)) || (await fs.exists(join(root, rel)))) continue;
    if (candidates.some((c) => rel.startsWith(`${c}/`) || c.startsWith(`${rel}/`))) continue;
    candidates.push(rel);
  }
  const projectFiles: string[] = [];
  for (const p of rels) {
    if (/^projects\/[^/]+\.json$/.test(p) && !(await fs.exists(join(root, p))))
      projectFiles.push(p);
  }
  const projectIds = new Set<string>();
  const projectsDir = join(root, "projects");
  for (const f of await fs.list(projectsDir)) {
    if (f.isDir || !f.name.endsWith(".json")) continue;
    // Зламаний файл (напр. конфлікт синхронізації) не заважає відновленню інших тем.
    const id = (await readJson(fs, join(projectsDir, f.name)))?.id;
    if (typeof id === "string") projectIds.add(id);
  }

  const chosen = rels.filter(
    (p) => projectFiles.includes(p) || candidates.some((rel) => p.startsWith(`${rel}/`)),
  );
  if (chosen.length === 0) return 0;
  await io.extractZip(
    zipPath,
    root,
    chosen.map((p) => prefix + p),
    prefix,
  );

  let added = 0;
  for (const rel of candidates) {
    const dir = join(root, rel);
    const id = (await readJson(fs, join(dir, "item.json")))?.id;
    // Той самий запис уже є під іншою текою: прибираємо лише щойно створене.
    if (typeof id === "string" && id !== basename(rel) && ids.has(id)) {
      await fs.remove(dir, { recursive: true });
      continue;
    }
    if (typeof id === "string") ids.add(id);
    ids.add(basename(rel));
    added++;
  }
  // Теми зіставляються за id з project.json; дубль під іншим іменем файлу прибирається.
  for (const p of projectFiles) {
    const target = join(root, p);
    const id = (await readJson(fs, target))?.id;
    if (typeof id !== "string") continue;
    if (projectIds.has(id)) await fs.remove(target);
    else projectIds.add(id);
  }
  return added;
}

/** Відновлення з zip у пам'яті (додаток без Rust-команд); ліміт `maxBytes`, типово `BACKUP_LIMIT_APP`. */
export async function restoreBackup(
  fs: VaultFs,
  root: string,
  zip: Uint8Array,
  options: BackupOptions = {},
): Promise<number> {
  const limit = options.maxBytes ?? BACKUP_LIMIT_APP;
  if (zip.length > limit) throw new BackupTooLargeError(zip.length, limit);
  let listed: { name: string; size: number }[];
  try {
    listed = listZipBytes(zip);
  } catch {
    throw new BackupFormatError();
  }
  const io: BackupIo = {
    writeZip: () => Promise.reject(new Error("read-only")),
    listZip: async () => listed,
    extractZip: (_path, to, names, stripPrefix) => extractZipBytes(fs, zip, to, names, stripPrefix),
  };
  return restoreBackupWith(fs, root, io, "");
}
