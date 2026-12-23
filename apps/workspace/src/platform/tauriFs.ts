import type { DirEntry, VaultFs } from "@study/vault";
import * as fs from "@tauri-apps/plugin-fs";

/** Нотатки не читають байти й хеші — дозволів на це в capabilities немає. */
const unsupported = (op: string) => () =>
  Promise.reject(new Error(`${op} is not available for the notes folder`));

/**
 * `VaultFs` для теки нотаток через `tauri-plugin-fs` (ПК і Android). Лише операції, які робить
 * `@study/notes-module` (текст, rename, remove, mkdir, exists, readDir); scope — тека нотаток,
 * яку Rust дозволяє під час роботи (`notes_dir.rs`). Атомарний запис — у модулі нотаток
 * (tmp → rename, із запасним шляхом «видалити ціль → rename», якщо rename поверх файлу не вміє ФС).
 */
export const tauriNotesFs: VaultFs = {
  readText: (path) => fs.readTextFile(path),
  async readTextPrefix(path, maxBytes) {
    const bytes = new TextEncoder().encode(await fs.readTextFile(path));
    return new TextDecoder().decode(bytes.subarray(0, maxBytes));
  },
  readBytes: unsupported("readBytes"),
  writeText: (path, content) => fs.writeTextFile(path, content),
  writeBytes: unsupported("writeBytes"),
  rename: (from, to) => fs.rename(from, to),
  copy: unsupported("copy"),
  remove: async (path, options) => {
    if (await fs.exists(path)) await fs.remove(path, { recursive: options?.recursive ?? false });
  },
  mkdir: (path) => fs.mkdir(path, { recursive: true }),
  exists: (path) => fs.exists(path),
  async list(path): Promise<DirEntry[]> {
    if (!(await fs.exists(path))) return [];
    return (await fs.readDir(path)).map((e) => ({ name: e.name, isDir: e.isDirectory }));
  },
  async size(path) {
    return new TextEncoder().encode(await fs.readTextFile(path)).length;
  },
  sha256: unsupported("sha256"),
};

/** Час зміни файлу (epoch мс) для дзеркала `Задачі.md`; null — файлу немає або ОС не каже. */
export async function tauriModifiedAt(path: string): Promise<number | null> {
  if (!(await fs.exists(path))) return null;
  const s = await fs.stat(path);
  return s.mtime ? s.mtime.getTime() : null;
}
