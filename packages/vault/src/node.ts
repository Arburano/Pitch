import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import * as fs from "node:fs/promises";
import type { DirEntry, VaultFs } from "./fs";

/** `VaultFs` на Node: CLI `life` і тести. */
export const nodeFs: VaultFs = {
  readText: (path) => fs.readFile(path, "utf8"),
  async readTextPrefix(path, maxBytes) {
    const handle = await fs.open(path, "r");
    try {
      const buf = Buffer.alloc(maxBytes);
      const { bytesRead } = await handle.read(buf, 0, maxBytes, 0);
      return new TextDecoder("utf-8").decode(buf.subarray(0, bytesRead));
    } finally {
      await handle.close();
    }
  },
  readBytes: async (path) => new Uint8Array(await fs.readFile(path)),
  writeText: (path, content) => fs.writeFile(path, content, "utf8"),
  writeBytes: (path, content) => fs.writeFile(path, content),
  async rename(from, to) {
    try {
      await fs.rename(from, to);
    } catch (e) {
      // Між файловими системами (кеш додатка → спільне сховище).
      if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
      await fs.cp(from, to, { recursive: true });
      await fs.rm(from, { recursive: true, force: true });
    }
  },
  copy: (from, to) => fs.copyFile(from, to),
  remove: (path, options) => fs.rm(path, { recursive: options?.recursive ?? false, force: true }),
  mkdir: async (path) => {
    await fs.mkdir(path, { recursive: true });
  },
  exists: (path) =>
    fs.access(path).then(
      () => true,
      () => false,
    ),
  async list(path): Promise<DirEntry[]> {
    try {
      const entries = await fs.readdir(path, { withFileTypes: true });
      return entries.map((e) => ({ name: e.name, isDir: e.isDirectory() }));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
  },
  size: async (path) => (await fs.stat(path)).size,
  sha256: (path) =>
    new Promise((resolve, reject) => {
      const hash = createHash("sha256");
      createReadStream(path)
        .on("data", (chunk) => hash.update(chunk))
        .on("error", reject)
        .on("end", () => resolve(hash.digest("hex")));
    }),
};
