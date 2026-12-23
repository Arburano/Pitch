import type { DirEntry, VaultFs } from "@study/vault";
import { invoke } from "@tauri-apps/api/core";
import * as fs from "@tauri-apps/plugin-fs";

async function digestHex(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `VaultFs` через `tauri-plugin-fs` (ПК і Android). Доступ обмежено scope у capabilities. */
export const tauriFs: VaultFs = {
  readText: (path) => fs.readTextFile(path),
  readBytes: (path) => fs.readFile(path),
  async readTextPrefix(path, maxBytes) {
    const file = await fs.open(path, { read: true });
    try {
      const buf = new Uint8Array(maxBytes);
      const n = (await file.read(buf)) ?? 0;
      return new TextDecoder().decode(buf.subarray(0, n));
    } finally {
      await file.close();
    }
  },
  writeText: (path, content) => fs.writeTextFile(path, content),
  writeBytes: (path, content) => fs.writeFile(path, content),
  rename: (from, to) => fs.rename(from, to),
  copy: (from, to) => fs.copyFile(from, to),
  remove: (path, options) =>
    fs
      .exists(path)
      .then((ok) => (ok ? fs.remove(path, { recursive: options?.recursive ?? false }) : undefined)),
  mkdir: (path) => fs.mkdir(path, { recursive: true }),
  exists: (path) => fs.exists(path),
  async list(path): Promise<DirEntry[]> {
    if (!(await fs.exists(path))) return [];
    return (await fs.readDir(path)).map((e) => ({ name: e.name, isDir: e.isDirectory }));
  },
  size: async (path) => (await fs.stat(path)).size,
  // Файли архіву хешує Rust частинами (відео — сотні МБ); решту (вибрані файли) — WebView.
  sha256: (path) =>
    invoke<string>("inbox_sha256", { path }).catch(async () => digestHex(await fs.readFile(path))),
};
