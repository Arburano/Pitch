import type { DirEntry, VaultFs } from "@study/vault";

/**
 * Віртуальний абсолютний корінь спільної теки LifeOS (SAF, Android). Модулі працюють з
 * абсолютними шляхами з `/`; адаптер відрізає цей префікс і передає плагіну шлях відносно
 * обраної теки (`content://…/tree/…`).
 */
export const SAF_ROOT = "/LifeOS";
/** Нотатки всередині спільної теки — як на ПК (`~/Documents/LifeOS/Notes`). */
export const SAF_NOTES_ROOT = `${SAF_ROOT}/Notes`;

export type PluginInvoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

interface Entry {
  name: string;
  isDir: boolean;
  mtime: number;
  size: number;
}

const cmd = (name: string) => `plugin:lifeos-files|${name}`;

/** `/LifeOS/Notes/a.md` → `Notes/a.md`; шлях поза коренем — виняток (не пишемо деінде). */
export function relOf(path: string): string {
  const p = path.replace(/\\/g, "/").replace(/\/+$/, "");
  if (p === SAF_ROOT) return "";
  if (!p.startsWith(`${SAF_ROOT}/`)) throw new Error(`Path is outside the LifeOS folder: ${path}`);
  return p.slice(SAF_ROOT.length + 1);
}

const unsupported = (op: string) => () =>
  Promise.reject(new Error(`${op} is not available for the LifeOS folder`));

export interface SafFs extends VaultFs {
  /** Час зміни файлу (epoch мс) або null — файлу немає / провайдер не каже. */
  modifiedAt(path: string): Promise<number | null>;
}

/**
 * `VaultFs` над спільною текою Android (плагін `lifeos-files`, Storage Access Framework). Лише
 * текстові операції, як `tauriNotesFs`: нотатки й `Задачі.md` не читають байти й хеші.
 * `rename` поверх наявного файлу відмовляє — атомарний запис модулів тоді видаляє ціль і
 * перейменовує ще раз (їхній запасний шлях).
 */
export function createSafFs(invoke: PluginInvoke, tree: string): SafFs {
  const call = <T>(name: string, args: Record<string, unknown>) =>
    invoke<T>(cmd(name), { tree, ...args });
  const stat = (path: string) =>
    call<{ exists: boolean; isDir: boolean; mtime: number; size: number }>("stat", {
      path: relOf(path),
    });
  return {
    readText: async (path) => (await call<{ text: string }>("read", { path: relOf(path) })).text,
    async readTextPrefix(path, maxBytes) {
      const { text } = await call<{ text: string }>("read", { path: relOf(path) });
      return new TextDecoder().decode(new TextEncoder().encode(text).subarray(0, maxBytes));
    },
    readBytes: unsupported("readBytes"),
    writeText: (path, text) => call<void>("write", { path: relOf(path), text }),
    writeBytes: unsupported("writeBytes"),
    rename: (from, to) => call<void>("rename", { from: relOf(from), to: relOf(to) }),
    copy: unsupported("copy"),
    remove: (path, options) =>
      call<void>("remove", { path: relOf(path), recursive: options?.recursive ?? false }),
    mkdir: (path) => call<void>("mkdir", { path: relOf(path) }),
    exists: async (path) => (await stat(path)).exists,
    async list(path): Promise<DirEntry[]> {
      const { entries } = await call<{ entries: Entry[] }>("list", { path: relOf(path) });
      return entries.map((e) => ({ name: e.name, isDir: e.isDir }));
    },
    size: async (path) => (await stat(path)).size,
    sha256: unsupported("sha256"),
    async modifiedAt(path) {
      const s = await stat(path);
      return s.exists && s.mtime > 0 ? s.mtime : null;
    },
  };
}

/** Обрана тека з `status` / `pick`. */
export interface SharedTree {
  uri: string;
  /** Для людини: `Documents/LifeOS`. */
  name: string;
}

export async function filesStatus(
  invoke: PluginInvoke,
): Promise<{ supported: boolean; trees: SharedTree[] }> {
  return invoke(cmd("status"));
}

export async function pickTree(invoke: PluginInvoke): Promise<SharedTree | null> {
  const r = await invoke<{ tree: SharedTree | null }>(cmd("pick"), {
    initial: "Documents/LifeOS",
  });
  return r.tree ?? null;
}

export async function releaseTree(invoke: PluginInvoke, uri: string): Promise<void> {
  await invoke(cmd("release"), { uri });
}
