import {
  type BackupIo,
  BackupTooLargeError,
  DEFAULT_BACKUP_POLICY,
  MemoryFs,
  memoryBackupIo,
  Vault,
} from "@study/vault";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BackupHost } from "../platform";
import {
  BACKUP_KEY,
  BackupLock,
  backupToFolder,
  downloadBackup,
  HOUR,
  joinPath,
  readBackupPolicy,
  shouldRunAuto,
  startAutoBackup,
  writeBackupPolicy,
} from "./backup";

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    m,
  };
}

const DAY = 86_400_000;
const NOW = new Date("2026-12-12T10:00:00Z");

/** Тека копій у тій самій MemoryFs, що й архів. */
function memoryHost(fs: MemoryFs, dir = "/Backups"): BackupHost & { io: BackupIo } {
  const io = memoryBackupIo(fs, { maxBytes: null });
  return {
    io,
    defaultDir: async () => dir,
    allowDir: async (p) => p,
    list: async (d) =>
      (await fs.exists(d))
        ? (await fs.list(d)).filter((e) => !e.isDir).map((e) => ({ name: e.name, size: 0 }))
        : [],
    remove: (p) => fs.remove(p),
    pickZip: async () => null,
  };
}

async function vaultWithItems() {
  const fs = new MemoryFs();
  const vault = new Vault(fs, "/Inbox", { deviceKind: "pc", clock: () => NOW });
  await vault.createItem({ text: "first note" });
  await vault.createItem({ text: "second note" });
  return { fs, vault };
}

describe("backup policy storage", () => {
  it("reads defaults from missing, broken or partial JSON", () => {
    const s = memoryStorage();
    expect(readBackupPolicy(s)).toEqual(DEFAULT_BACKUP_POLICY);
    s.setItem(BACKUP_KEY, "{not json");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(readBackupPolicy(s)).toEqual(DEFAULT_BACKUP_POLICY);
    s.setItem(BACKUP_KEY, JSON.stringify({ auto: true, keep: 7 }));
    expect(readBackupPolicy(s)).toMatchObject({ auto: true, keep: 5, every: "7d" });
  });

  it("round-trips a policy", () => {
    const s = memoryStorage();
    const p = {
      ...DEFAULT_BACKUP_POLICY,
      auto: true,
      folder: "/x",
      lastBackupAt: NOW.toISOString(),
    };
    writeBackupPolicy(p, s);
    expect(readBackupPolicy(s)).toEqual(p);
  });
});

describe("shouldRunAuto", () => {
  it("runs only when on and the interval has passed", () => {
    const on = { ...DEFAULT_BACKUP_POLICY, auto: true, every: "1d" as const };
    expect(shouldRunAuto({ ...on, auto: false }, NOW)).toBe(false);
    expect(shouldRunAuto(on, NOW)).toBe(true);
    const last = new Date(NOW.getTime() - DAY + 1000).toISOString();
    expect(shouldRunAuto({ ...on, lastBackupAt: last }, NOW)).toBe(false);
    expect(shouldRunAuto({ ...on, lastBackupAt: last }, new Date(NOW.getTime() + 1000))).toBe(true);
  });
});

describe("joinPath", () => {
  it("keeps the folder's separator", () => {
    expect(joinPath("/a/b", "x.zip")).toBe("/a/b/x.zip");
    expect(joinPath("/a/b/", "x.zip")).toBe("/a/b/x.zip");
    expect(joinPath("C:\\Users\\me\\Backups", "x.zip")).toBe("C:\\Users\\me\\Backups\\x.zip");
  });
});

describe("backupToFolder", () => {
  it("writes a named zip and rotates to keep", async () => {
    const { fs, vault } = await vaultWithItems();
    const host = memoryHost(fs);
    await fs.mkdir("/Backups");
    for (const n of ["share-archive-20260101-1000.zip", "share-archive-20260102-1000.zip"])
      await fs.writeBytes(`/Backups/${n}`, new Uint8Array([1]));
    await fs.writeBytes("/Backups/notes.txt", new Uint8Array([1]));
    const progress: number[] = [];
    const r = await backupToFolder(
      vault,
      host,
      { ...DEFAULT_BACKUP_POLICY, keep: 1 },
      NOW,
      (done) => progress.push(done),
    );
    expect(r.path).toMatch(/^\/Backups\/share-archive-\d{8}-\d{6}\.zip$/);
    expect(r.bytes).toBeGreaterThan(0);
    expect(r.at).toBe(NOW.toISOString());
    expect(r.deleted.sort()).toEqual([
      "share-archive-20260101-1000.zip",
      "share-archive-20260102-1000.zip",
    ]);
    expect(progress.length).toBeGreaterThan(0);
    const left = (await fs.list("/Backups")).map((e) => e.name).sort();
    expect(left).toEqual([r.path.slice("/Backups/".length), "notes.txt"].sort());
  });

  it("uses the policy folder and refuses a backup over maxBytes", async () => {
    const { fs, vault } = await vaultWithItems();
    const host = memoryHost(fs);
    const allow = vi.spyOn(host, "allowDir");
    const r = await backupToFolder(vault, host, { ...DEFAULT_BACKUP_POLICY, folder: "/Mine" }, NOW);
    expect(allow).toHaveBeenCalledWith("/Mine");
    expect(r.path.startsWith("/Mine/")).toBe(true);
    await expect(
      backupToFolder(vault, host, { ...DEFAULT_BACKUP_POLICY, maxBytes: 1 }, NOW),
    ).rejects.toBeInstanceOf(BackupTooLargeError);
  });
});

describe("downloadBackup", () => {
  it("hands the zip to save and returns null when cancelled", async () => {
    const { fs, vault } = await vaultWithItems();
    const save = vi.fn(async () => true);
    const r = await downloadBackup(vault, fs, save, DEFAULT_BACKUP_POLICY, NOW);
    expect(save).toHaveBeenCalledOnce();
    expect(r?.bytes).toBeGreaterThan(0);
    expect(await downloadBackup(vault, fs, async () => false, DEFAULT_BACKUP_POLICY, NOW)).toBe(
      null,
    );
  });
});

describe("BackupLock", () => {
  it("never runs two jobs at once", async () => {
    const lock = new BackupLock();
    let release: () => void = () => {};
    const first = lock.run(() => new Promise<string>((r) => (release = () => r("a"))));
    expect(lock.busy).toBe(true);
    expect(await lock.run(async () => "b")).toBe(null);
    release();
    expect(await first).toBe("a");
    expect(await lock.run(async () => "c")).toBe("c");
  });
});

describe("startAutoBackup", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("checks at start and every hour, backing up only when due", async () => {
    vi.useFakeTimers();
    let now = NOW.getTime();
    let policy = { ...DEFAULT_BACKUP_POLICY, auto: true, every: "1d" as const };
    const backup = vi.fn(async (_p: unknown, at: Date) => {
      policy = { ...policy, lastBackupAt: at.toISOString() };
    });
    const stop = startAutoBackup({
      lock: new BackupLock(),
      policy: () => policy,
      backup,
      onError: () => {},
      now: () => new Date(now),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(backup).toHaveBeenCalledTimes(1);
    for (let h = 0; h < 23; h++) {
      now += HOUR;
      await vi.advanceTimersByTimeAsync(HOUR);
    }
    expect(backup).toHaveBeenCalledTimes(1);
    now += HOUR;
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(backup).toHaveBeenCalledTimes(2);
    stop();
    now += 10 * DAY;
    await vi.advanceTimersByTimeAsync(10 * HOUR);
    expect(backup).toHaveBeenCalledTimes(2);
  });

  it("does nothing when off, skips while busy and reports errors quietly", async () => {
    vi.useFakeTimers();
    let policy = { ...DEFAULT_BACKUP_POLICY, auto: false };
    const lock = new BackupLock();
    const errors: unknown[] = [];
    const backup = vi.fn(async () => {
      throw new Error("disk full");
    });
    const stop = startAutoBackup({
      lock,
      policy: () => policy,
      backup,
      onError: (e) => errors.push(e),
      now: () => NOW,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(backup).not.toHaveBeenCalled();
    policy = { ...policy, auto: true };
    let release: () => void = () => {};
    const manual = lock.run(() => new Promise<void>((r) => (release = r)));
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(backup).not.toHaveBeenCalled();
    release();
    await manual;
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(backup).toHaveBeenCalledTimes(1);
    expect(errors).toHaveLength(1);
    expect(lock.busy).toBe(false);
    stop();
  });
});
