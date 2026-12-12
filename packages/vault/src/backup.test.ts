import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BackupFormatError,
  BackupTooLargeError,
  backupName,
  createBackup,
  restoreBackup,
} from "./backup";
import { MemoryFs } from "./memory";
import { nodeFs } from "./node";
import { Vault } from "./vault";

describe("backup", () => {
  let dir: string;
  let root: string;
  let vault: Vault;
  const now = new Date("2026-12-06T10:00:00.000Z");

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "backup_test"));
    root = join(dir, "Inbox");
    vault = new Vault(nodeFs, root, { deviceKind: "pc", clock: () => now });
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("names the file share-archive-YYYYMMDD-HHmm.zip in local time", () => {
    expect(backupName(new Date(2026, 11, 6, 10, 0))).toBe("share-archive-20261206-1000.zip");
    expect(backupName(new Date(2026, 0, 2, 3, 4))).toBe("share-archive-20260102-0304.zip");
  });

  it("round-trips: restores only what is missing, then nothing", async () => {
    const kept = await vault.createItem({ text: "kept" });
    const lost = await vault.createItem({ text: "lost" });
    await vault.createProject("Ideas");
    const zip = await vault.createBackup();

    await rm(lost.item.dirPath, { recursive: true });
    await rm(join(root, "projects", "ideas.json"));
    expect(await vault.restoreBackup(zip)).toBe(1);
    const ids = (await vault.listItems()).map((e) => e.item.id);
    expect(ids).toContain(kept.item.id);
    expect(ids).toContain(lost.item.id);
    expect((await vault.listProjects()).map((p) => p.name)).toEqual(["Ideas"]);
    expect(await vault.restoreBackup(zip)).toBe(0);
  });

  it("uses posix paths relative to Inbox and skips .tmp, .partial and .cache", async () => {
    const r = await vault.createItem({ text: "x" });
    await nodeFs.writeText(join(r.item.dirPath, "half.partial"), "p");
    await nodeFs.writeText(join(r.item.dirPath, "x.tmp"), "t");
    await nodeFs.mkdir(join(root, ".cache"));
    await nodeFs.writeText(join(root, ".cache", "a.bin"), "c");
    await vault.writeStignore();
    const names = Object.keys((await import("fflate")).unzipSync(await vault.createBackup()));
    expect(names).toContain(`items/2026/12/${r.item.id}/item.json`);
    expect(names).toContain(".stignore");
    expect(names.some((n) => /\.(tmp|partial)$|\.cache/.test(n))).toBe(false);
  });

  it("never overwrites, and skips an item that sits in the trash", async () => {
    const a = await vault.createItem({ text: "a" });
    const zip = await vault.createBackup();
    await vault.deleteItem(a.item.id);
    expect(await vault.restoreBackup(zip)).toBe(0);
    expect((await vault.listTrash()).map((e) => e.item.id)).toEqual([a.item.id]);
    expect(await vault.listItems()).toEqual([]);
  });

  it("copies a trashed backup item into trash/", async () => {
    const a = await vault.createItem({ text: "a" });
    await vault.createItem({ text: "b" });
    await vault.deleteItem(a.item.id);
    const zip = await vault.createBackup();
    await vault.purgeItem(a.item.id);
    expect(await vault.restoreBackup(zip)).toBe(1);
    expect((await vault.listTrash()).map((e) => e.item.id)).toEqual([a.item.id]);
  });

  it("matches topics by id from project.json, not by file name, and keeps existing ones", async () => {
    const fs = new MemoryFs();
    await fs.seed("/Inbox/projects/renamed.json", JSON.stringify({ id: "ideas", name: "Mine" }));
    const zip = zipSync({
      "projects/ideas.json": strToU8(JSON.stringify({ id: "ideas", name: "Theirs" })),
      "projects/other.json": strToU8(JSON.stringify({ id: "other", name: "Other" })),
      "projects/renamed.json": strToU8(JSON.stringify({ id: "x", name: "Clash" })),
    });
    expect(await restoreBackup(fs, "/Inbox", zip)).toBe(0);
    expect(await fs.exists("/Inbox/projects/ideas.json")).toBe(false);
    expect(await fs.exists("/Inbox/projects/other.json")).toBe(true);
    expect(JSON.parse(await fs.readText("/Inbox/projects/renamed.json")).name).toBe("Mine");
  });

  it("detects the archive root: top level, Inbox/ inside, or error", async () => {
    const fs = new MemoryFs();
    const item = (id: string) => strToU8(JSON.stringify({ id }));
    expect(
      await restoreBackup(fs, "/Inbox", zipSync({ "items/2026/12/A/item.json": item("A") })),
    ).toBe(1);
    expect(
      await restoreBackup(fs, "/Inbox", zipSync({ "Inbox/items/2026/12/B/item.json": item("B") })),
    ).toBe(1);
    expect(await fs.exists("/Inbox/items/2026/12/B/item.json")).toBe(true);
    await expect(restoreBackup(fs, "/Inbox", zipSync({ "x.txt": strToU8("x") }))).rejects.toThrow(
      new BackupFormatError().message,
    );
    await expect(restoreBackup(fs, "/Inbox", strToU8("not a zip"))).rejects.toBeInstanceOf(
      BackupFormatError,
    );
  });

  it("ignores entries that would escape the folder", async () => {
    const fs = new MemoryFs();
    const zip = zipSync({
      "items/2026/12/A/item.json": strToU8(JSON.stringify({ id: "A" })),
      "items/../../evil/item.json": strToU8(JSON.stringify({ id: "E" })),
    });
    expect(await restoreBackup(fs, "/Inbox", zip)).toBe(1);
    expect(await fs.exists("/evil/item.json")).toBe(false);
  });

  it("works on an empty archive folder", async () => {
    const fs = new MemoryFs();
    const zip = await createBackup(fs, "/Inbox");
    await expect(restoreBackup(fs, "/Inbox", zip)).rejects.toBeInstanceOf(BackupFormatError);
  });

  it("refuses a too-big archive before reading anything", async () => {
    const mem = new MemoryFs();
    await mem.seed("/Inbox/items/2026/12/A/item.json", "{}");
    let reads = 0;
    const fake = Object.create(mem) as MemoryFs;
    fake.size = async () => 3 * 1024 * 1024 * 1024;
    fake.readBytes = async (p) => {
      reads++;
      return mem.readBytes(p);
    };
    const err = await createBackup(fake, "/Inbox").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BackupTooLargeError);
    expect(err).toMatchObject({ limit: 500 * 1024 * 1024 });
    expect(reads).toBe(0);
    await expect(createBackup(fake, "/Inbox", { maxBytes: 4 * 1024 ** 3 })).resolves.toBeDefined();
  });

  it("refuses a too-big zip before unpacking, and skips foreign tmp/partial/cache entries", async () => {
    const fs = new MemoryFs();
    const item = strToU8(JSON.stringify({ id: "A" }));
    const zip = zipSync({
      "items/2026/12/A/item.json": item,
      "items/2026/12/A/x.partial": strToU8("p"),
      "items/2026/12/A/.cache/c.bin": strToU8("c"),
      "items/2026/12/A/y.tmp": strToU8("t"),
    });
    await expect(restoreBackup(fs, "/Inbox", zip, { maxBytes: 10 })).rejects.toBeInstanceOf(
      BackupTooLargeError,
    );
    expect(await restoreBackup(fs, "/Inbox", zip)).toBe(1);
    expect(await fs.exists("/Inbox/items/2026/12/A/item.json")).toBe(true);
    expect(await fs.exists("/Inbox/items/2026/12/A/x.partial")).toBe(false);
    expect(await fs.exists("/Inbox/items/2026/12/A/.cache/c.bin")).toBe(false);
    expect(await fs.exists("/Inbox/items/2026/12/A/y.tmp")).toBe(false);
  });
});
