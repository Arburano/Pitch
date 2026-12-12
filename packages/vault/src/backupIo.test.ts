import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BackupExistsError, BackupTooLargeError, memoryBackupIo } from "./backupIo";
import { MemoryFs } from "./memory";
import { nodeBackupIo, nodeFs } from "./node";
import { Vault } from "./vault";

describe("nodeBackupIo", () => {
  let dir: string;
  let root: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "backup_io"));
    root = join(dir, "Inbox");
    await mkdir(join(root, "items/2026/12/A"), { recursive: true });
    await writeFile(join(root, "items/2026/12/A/item.json"), JSON.stringify({ id: "A" }));
    await writeFile(join(root, "items/2026/12/A/video.mp4"), randomBytes(3 * 1024 * 1024));
    await writeFile(join(root, "items/2026/12/A/raw.txt"), "word ".repeat(400_000));
    await writeFile(join(root, "items/2026/12/A/empty.txt"), "");
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const files = [
    "items/2026/12/A/item.json",
    "items/2026/12/A/video.mp4",
    "items/2026/12/A/raw.txt",
    "items/2026/12/A/empty.txt",
  ];

  it("streams a few MB into a zip that fflate reads, and back out", async () => {
    const progress: number[] = [];
    const dest = join(dir, "out", "b.zip");
    const { bytes } = await nodeBackupIo.writeZip(dest, root, files, (d) => progress.push(d));
    expect(progress).toEqual([1, 2, 3, 4]);
    expect(bytes).toBeGreaterThan(3 * 1024 * 1024);
    expect(await nodeFs.exists(`${dest}.partial`)).toBe(false);

    const unzipped = unzipSync(new Uint8Array(await readFile(dest)));
    expect(Object.keys(unzipped).sort()).toEqual([...files].sort());

    const listed = await nodeBackupIo.listZip(dest);
    expect(listed.find((e) => e.name.endsWith("raw.txt"))?.size).toBe(2_000_000);

    const to = join(dir, "restore");
    await nodeBackupIo.extractZip(dest, to, [
      "items/2026/12/A/video.mp4",
      "items/2026/12/A/raw.txt",
      "items/2026/12/A/empty.txt",
      "../escape.txt",
    ]);
    for (const f of ["video.mp4", "raw.txt", "empty.txt"]) {
      const a = await readFile(join(root, "items/2026/12/A", f));
      const b = await readFile(join(to, "items/2026/12/A", f));
      expect(b.equals(a)).toBe(true);
    }
    expect(await nodeFs.exists(join(to, "items/2026/12/A/item.json"))).toBe(false);
    expect(await nodeFs.exists(join(to, "items/2026/12/A/raw.txt.partial"))).toBe(false);

    // Наявні файли не перезаписуються.
    await writeFile(join(to, "items/2026/12/A/raw.txt"), "mine");
    await nodeBackupIo.extractZip(dest, to, [
      "items/2026/12/A/raw.txt",
      "items/2026/12/A/item.json",
    ]);
    expect(await readFile(join(to, "items/2026/12/A/raw.txt"), "utf8")).toBe("mine");
    expect(await nodeFs.exists(join(to, "items/2026/12/A/item.json"))).toBe(true);
    expect(await nodeFs.exists(join(dir, "escape.txt"))).toBe(false);
  });

  it("restores an Inbox/-prefixed zip into Inbox and refuses to overwrite a zip", async () => {
    const dest = join(dir, "b.zip");
    await nodeBackupIo.writeZip(
      dest,
      dir,
      files.map((f) => `Inbox/${f}`),
    );
    await expect(nodeBackupIo.writeZip(dest, root, files)).rejects.toBeInstanceOf(
      BackupExistsError,
    );
    const target = join(dir, "New");
    await mkdir(target);
    const vault = new Vault(nodeFs, target, { deviceKind: "pc" });
    expect(await vault.restoreBackupFrom(nodeBackupIo, dest)).toBe(1);
    const raw = await readFile(join(target, "items/2026/12/A/raw.txt"));
    expect(raw.equals(await readFile(join(root, "items/2026/12/A/raw.txt")))).toBe(true);
    expect(await nodeFs.exists(join(target, "Inbox"))).toBe(false);
  });

  it("fails a file whose CRC does not match and leaves nothing behind", async () => {
    const dest = join(dir, "c.zip");
    await writeFile(join(root, "items/2026/12/A/plain.mp4"), "stored bytes here");
    await nodeBackupIo.writeZip(dest, root, ["items/2026/12/A/plain.mp4"]);
    const buf = await readFile(dest);
    const at = buf.indexOf("stored bytes here");
    expect(at).toBeGreaterThan(0);
    buf[at] = "X".charCodeAt(0);
    await writeFile(dest, buf);
    const to = join(dir, "bad");
    await expect(nodeBackupIo.extractZip(dest, to, ["items/2026/12/A/plain.mp4"])).rejects.toThrow(
      /CRC/,
    );
    expect(await nodeFs.exists(join(to, "items/2026/12/A/plain.mp4"))).toBe(false);
    expect(await nodeFs.exists(join(to, "items/2026/12/A/plain.mp4.partial"))).toBe(false);
  });

  it("rejects a file that is not a zip", async () => {
    await writeFile(join(dir, "x.zip"), "not a zip");
    await expect(nodeBackupIo.listZip(join(dir, "x.zip"))).rejects.toThrow();
  });
});

describe("memoryBackupIo", () => {
  it("keeps its own size guard", async () => {
    const fs = new MemoryFs();
    await fs.seed("/Inbox/a.txt", "x".repeat(100));
    const io = memoryBackupIo(fs, { maxBytes: 10 });
    await expect(io.writeZip("/b.zip", "/Inbox", ["a.txt"])).rejects.toBeInstanceOf(
      BackupTooLargeError,
    );
    const free = memoryBackupIo(fs, { maxBytes: null });
    await free.writeZip("/b.zip", "/Inbox", ["a.txt"]);
    expect(await free.listZip("/b.zip")).toEqual([{ name: "a.txt", size: 100 }]);
    await expect(io.listZip("/b.zip")).rejects.toBeInstanceOf(BackupTooLargeError);
    await fs.seed("/Out/a.txt", "mine");
    await free.extractZip("/b.zip", "/Out", ["a.txt"]);
    expect(await fs.readText("/Out/a.txt")).toBe("mine");
    await free.extractZip("/b.zip", "/Out2", ["a.txt"]);
    expect((await fs.readText("/Out2/a.txt")).length).toBe(100);
    expect(await fs.exists("/Out2/a.txt.partial")).toBe(false);
  });
});
