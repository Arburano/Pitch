import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import * as fs from "node:fs/promises";
import { dirname, join } from "node:path";
import { finished } from "node:stream/promises";
import { crc32 } from "node:zlib";
import { Inflate, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { BackupExistsError, type BackupIo, safeEntry, storedInZip } from "./backupIo";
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

/** Запис у потік з урахуванням backpressure. */
async function writeChunk(out: WriteStream, chunk: Uint8Array): Promise<void> {
  if (!out.write(chunk)) {
    await new Promise<void>((resolve, reject) => {
      const done = (e?: Error) => {
        out.off("drain", done);
        out.off("error", done);
        if (e) reject(e);
        else resolve();
      };
      out.on("drain", done);
      out.on("error", done);
    });
  }
}

interface CentralEntry {
  name: string;
  crc: number;
  size: number;
  compressedSize: number;
  method: number;
  offset: number;
}

/** Читає `length` байтів з позиції `position`. */
async function readAt(handle: fs.FileHandle, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buf, 0, length, position);
  return buf.subarray(0, bytesRead);
}

/** Центральний каталог zip (з Zip64), без читання даних файлів. */
async function readCentral(path: string): Promise<CentralEntry[]> {
  const handle = await fs.open(path, "r");
  try {
    const size = (await handle.stat()).size;
    const tailLen = Math.min(size, 65_557);
    const tail = await readAt(handle, size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error("Not a zip file");
    let count = tail.readUInt16LE(eocd + 10);
    let cdSize = tail.readUInt32LE(eocd + 12);
    let cdOffset = tail.readUInt32LE(eocd + 16);
    const loc = eocd - 20;
    if (loc >= 0 && tail.readUInt32LE(loc) === 0x07064b50) {
      const z64 = await readAt(handle, Number(tail.readBigUInt64LE(loc + 8)), 56);
      if (z64.readUInt32LE(0) !== 0x06064b50) throw new Error("Broken Zip64 record");
      count = Number(z64.readBigUInt64LE(32));
      cdSize = Number(z64.readBigUInt64LE(40));
      cdOffset = Number(z64.readBigUInt64LE(48));
    }
    const cd = await readAt(handle, cdOffset, cdSize);
    const out: CentralEntry[] = [];
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error("Broken central directory");
      const method = cd.readUInt16LE(p + 10);
      const crc = cd.readUInt32LE(p + 16);
      let compressedSize = cd.readUInt32LE(p + 20);
      let entrySize = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      let offset = cd.readUInt32LE(p + 42);
      const name = cd.subarray(p + 46, p + 46 + nameLen).toString("utf8");
      let e = p + 46 + nameLen;
      const extraEnd = e + extraLen;
      while (e + 4 <= extraEnd) {
        const id = cd.readUInt16LE(e);
        const len = cd.readUInt16LE(e + 2);
        if (id === 0x0001) {
          let q = e + 4;
          const next = () => {
            const v = Number(cd.readBigUInt64LE(q));
            q += 8;
            return v;
          };
          if (entrySize === 0xffffffff) entrySize = next();
          if (compressedSize === 0xffffffff) compressedSize = next();
          if (offset === 0xffffffff) offset = next();
        }
        e += 4 + len;
      }
      out.push({ name, crc, size: entrySize, compressedSize, method, offset });
      p = extraEnd + commentLen;
    }
    return out;
  } finally {
    await handle.close();
  }
}

/**
 * Переносить готовий `partial` у `target`, лише якщо `target` немає (атомарно через hard link,
 * де ФС це вміє). Повертає `false`, якщо ціль уже є; `partial` тоді видаляється.
 */
async function publishNew(partial: string, target: string): Promise<boolean> {
  try {
    await fs.link(partial, target);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      await fs.rm(partial, { force: true });
      return false;
    }
    // ФС без hard link (FAT, деякі мережеві): перевірка + rename.
    if (
      await fs.lstat(target).then(
        () => true,
        () => false,
      )
    ) {
      await fs.rm(partial, { force: true });
      return false;
    }
    await fs.rename(partial, target);
    return true;
  }
  await fs.rm(partial, { force: true });
  return true;
}

const exists = (path: string) =>
  fs.lstat(path).then(
    () => true,
    () => false,
  );

/**
 * Потоковий `BackupIo` для Node (CLI): fflate `Zip` пише частинами у файловий потік, читання —
 * за центральним каталогом (з Zip64) і потоковим `Inflate` для кожного обраного файлу з перевіркою
 * CRC-32. Цілий архів у пам'ять не потрапляє. Як і Rust-команди: zip і кожен розпакований файл
 * пишуться через `.partial` (create_new) → перенесення, наявне ніколи не перезаписується.
 */
export const nodeBackupIo: BackupIo = {
  async writeZip(dest, root, files, onProgress) {
    if (await exists(dest)) throw new BackupExistsError(dest);
    await fs.mkdir(dirname(dest), { recursive: true });
    const partial = `${dest}.partial`;
    await fs.rm(partial, { force: true });
    const out = createWriteStream(partial, { flags: "wx" });
    let failure: Error | null = null;
    let pending: Uint8Array[] = [];
    const zip = new Zip((err, chunk) => {
      if (err) failure = err;
      else pending.push(chunk);
    });
    const flush = async () => {
      const chunks = pending;
      pending = [];
      for (const c of chunks) if (c.length > 0) await writeChunk(out, c);
      if (failure) throw failure;
    };
    try {
      let done = 0;
      for (const name of files) {
        const entry = storedInZip(name)
          ? new ZipPassThrough(name)
          : new ZipDeflate(name, { level: 6 });
        zip.add(entry);
        for await (const chunk of createReadStream(join(root, name))) {
          entry.push(chunk as Buffer, false);
          await flush();
        }
        entry.push(new Uint8Array(0), true);
        await flush();
        onProgress?.(++done, files.length);
      }
      zip.end();
      await flush();
      out.end();
      await finished(out);
      if (!(await publishNew(partial, dest))) throw new BackupExistsError(dest);
      return { bytes: (await fs.stat(dest)).size };
    } catch (e) {
      out.destroy();
      await fs.rm(partial, { force: true });
      throw e;
    }
  },

  async listZip(path) {
    return (await readCentral(path)).map((e) => ({ name: e.name, size: e.size }));
  },

  async extractZip(path, root, names, stripPrefix = "") {
    const wanted = new Set(
      names.filter((n) => n.startsWith(stripPrefix) && safeEntry(n.slice(stripPrefix.length))),
    );
    const entries = (await readCentral(path)).filter((e) => wanted.has(e.name));
    const handle = await fs.open(path, "r");
    try {
      for (const entry of entries) {
        if (entry.method !== 0 && entry.method !== 8)
          throw new Error(`Unsupported compression ${entry.method} in ${entry.name}`);
        const target = join(root, entry.name.slice(stripPrefix.length));
        if (await exists(target)) continue;
        const local = await readAt(handle, entry.offset, 30);
        if (local.readUInt32LE(0) !== 0x04034b50) throw new Error(`Broken entry ${entry.name}`);
        const start = entry.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
        await fs.mkdir(dirname(target), { recursive: true });
        const partial = `${target}.partial`;
        await fs.rm(partial, { force: true });
        const out = createWriteStream(partial, { flags: "wx" });
        let crc = 0;
        const write = async (c: Uint8Array) => {
          crc = crc32(c, crc);
          await writeChunk(out, c);
        };
        try {
          if (entry.compressedSize > 0) {
            const input = createReadStream(path, {
              start,
              end: start + entry.compressedSize - 1,
            });
            if (entry.method === 0) {
              for await (const chunk of input) await write(chunk as Buffer);
            } else {
              let pending: Uint8Array[] = [];
              const inflate = new Inflate((chunk) => {
                pending.push(chunk);
              });
              const flush = async () => {
                const chunks = pending;
                pending = [];
                for (const c of chunks) await write(c);
              };
              for await (const chunk of input) {
                inflate.push(chunk as Buffer, false);
                await flush();
              }
              inflate.push(new Uint8Array(0), true);
              await flush();
            }
          }
          out.end();
          await finished(out);
          if (crc >>> 0 !== entry.crc >>> 0) throw new Error(`${entry.name}: CRC mismatch`);
          await publishNew(partial, target);
        } catch (e) {
          out.destroy();
          await fs.rm(partial, { force: true });
          throw e;
        }
      }
    } finally {
      await handle.close();
    }
  },
};
