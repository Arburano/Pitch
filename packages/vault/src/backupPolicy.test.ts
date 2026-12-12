import { describe, expect, it } from "vitest";
import {
  type BackupPolicy,
  DEFAULT_BACKUP_POLICY,
  isBackupDue,
  NO_TOPIC,
  parseBackupPolicy,
  rotateBackups,
} from "./backupPolicy";
import { MemoryFs } from "./memory";
import { Vault } from "./vault";

describe("parseBackupPolicy", () => {
  it("gives defaults for missing, old or broken JSON", () => {
    expect(parseBackupPolicy(undefined)).toEqual(DEFAULT_BACKUP_POLICY);
    expect(parseBackupPolicy("x")).toEqual(DEFAULT_BACKUP_POLICY);
    expect(
      parseBackupPolicy({
        auto: "yes",
        every: "2d",
        keep: 4,
        maxBytes: -1,
        topics: { a: { include: false, limitBytes: "big" }, b: 3 },
        lastBackupAt: "never",
        folder: "",
      }),
    ).toEqual({
      ...DEFAULT_BACKUP_POLICY,
      topics: { a: { include: false, limitBytes: null, periodDays: null } },
    });
  });

  it("keeps valid values", () => {
    const p: BackupPolicy = {
      folder: "/b",
      auto: true,
      every: "1d",
      keep: 0,
      maxBytes: 1000,
      topics: { [NO_TOPIC]: { include: true, limitBytes: 5, periodDays: 30 } },
      lastBackupAt: "2026-12-01T00:00:00.000Z",
    };
    expect(parseBackupPolicy(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
});

describe("isBackupDue / rotateBackups", () => {
  const now = new Date("2026-12-10T00:00:00.000Z");
  it("is due when the interval has passed or there was no backup", () => {
    expect(isBackupDue(undefined, "7d", now)).toBe(true);
    expect(isBackupDue("garbage", "1d", now)).toBe(true);
    expect(isBackupDue("2026-12-03T00:00:00.000Z", "7d", now)).toBe(true);
    expect(isBackupDue("2026-12-03T00:00:01.000Z", "7d", now)).toBe(false);
    expect(isBackupDue("2026-12-09T12:00:00.000Z", "1d", now)).toBe(false);
  });

  it("deletes the oldest share-archive zips beyond keep, never other files", () => {
    const names = [
      "share-archive-20261201-1000.zip",
      "notes.txt",
      "share-archive-20261130-2359.zip",
      "share-archive-20261205-0800.zip",
      "other.zip",
    ];
    expect(rotateBackups(names, 1)).toEqual([
      "share-archive-20261130-2359.zip",
      "share-archive-20261201-1000.zip",
    ]);
    expect(rotateBackups(names, 3)).toEqual([]);
    expect(
      rotateBackups(
        [
          "share-archive-20261205-080059.zip",
          "share-archive-20261205-0800.zip",
          "share-archive-20261205-080001.zip",
        ],
        1,
      ),
    ).toEqual(["share-archive-20261205-0800.zip", "share-archive-20261205-080001.zip"]);
    expect(rotateBackups(names, 0)).toEqual([]);
  });
});

describe("planBackup", () => {
  const now = new Date("2026-12-10T00:00:00.000Z");
  const day = 86_400_000;

  async function setup() {
    const fs = new MemoryFs();
    let t = now.getTime();
    const vault = new Vault(fs, "/Inbox", { deviceKind: "pc", clock: () => new Date(t) });
    await vault.createProject("Big");
    await vault.createProject("Small");
    const add = async (text: string, ageDays: number, projects: string[]) => {
      t = now.getTime() - ageDays * day;
      const r = await vault.createItem({ text });
      if (r.type !== "created") throw new Error("dup");
      if (projects.length > 0) await vault.setProjects(r.item.id, projects);
      await fs.seed(`${r.item.dirPath}/blob.bin`, new Uint8Array(10_000));
      await fs.seed(`${r.item.dirPath}/x.partial`, "p");
      return r.item;
    };
    const items = {
      newBig: await add("new big", 1, ["big"]),
      midBig: await add("mid big", 10, ["big"]),
      oldBig: await add("old big", 100, ["big"]),
      both: await add("both", 2, ["small", "big"]),
      none: await add("none", 5, []),
    };
    await fs.seed("/Inbox/sources/s.json", "{}");
    await fs.seed("/Inbox/boards/big.json", "{}");
    await fs.seed("/Inbox/.cache/c.bin", "c");
    t = now.getTime();
    return { fs, vault, items };
  }
  const dir = (p: string) => p.slice("/Inbox/".length);

  it("takes everything by default, without temp files and caches", async () => {
    const { vault, items } = await setup();
    const plan = await vault.planBackup(DEFAULT_BACKUP_POLICY, now);
    expect(plan.skipped).toEqual([]);
    expect(plan.tooLarge).toBeUndefined();
    expect(plan.files).toEqual(expect.arrayContaining(["sources/s.json", "boards/big.json"]));
    expect(plan.files).toContain("projects/big.json");
    for (const i of Object.values(items))
      expect(plan.files).toContain(`${dir(i.dirPath)}/blob.bin`);
    expect(plan.files.some((f) => f.endsWith(".partial") || f.startsWith(".cache"))).toBe(false);
  });

  it("applies include, period and per-topic limit, newest first, charged to the primary topic", async () => {
    const { vault, items } = await setup();
    const blobs = async (p: BackupPolicy) => {
      const plan = await vault.planBackup(p, now);
      return {
        plan,
        has: (i: { dirPath: string }) => plan.files.includes(`${dir(i.dirPath)}/blob.bin`),
      };
    };
    // «Big»: лише 30 днів; «Без теми» — виключено.
    let r = await blobs({
      ...DEFAULT_BACKUP_POLICY,
      topics: {
        big: { include: true, limitBytes: null, periodDays: 30 },
        [NO_TOPIC]: { include: false, limitBytes: null, periodDays: null },
      },
    });
    expect([r.has(items.newBig), r.has(items.midBig), r.has(items.oldBig)]).toEqual([
      true,
      true,
      false,
    ]);
    expect(r.has(items.none)).toBe(false);
    expect(r.has(items.both)).toBe(true);
    expect(r.plan.skipped.map((s) => [s.topicId, s.items]).sort()).toEqual([
      ["__none__", 1],
      ["big", 1],
    ]);

    // «Big» вміщає лише один запис: найновіший; «both» рахується в «small» (основна), тож береться.
    r = await blobs({
      ...DEFAULT_BACKUP_POLICY,
      topics: { big: { include: true, limitBytes: 15_000, periodDays: null } },
    });
    expect([r.has(items.newBig), r.has(items.midBig), r.has(items.oldBig)]).toEqual([
      true,
      false,
      false,
    ]);
    expect(r.has(items.both)).toBe(true);
    expect(r.plan.skipped).toEqual([{ topicId: "big", items: 2, bytes: expect.any(Number) }]);

    // «Small» виключено, але «both» бере «Big» і рахує у свій ліміт.
    r = await blobs({
      ...DEFAULT_BACKUP_POLICY,
      topics: {
        small: { include: false, limitBytes: null, periodDays: null },
        big: { include: true, limitBytes: 15_000, periodDays: null },
      },
    });
    expect(r.has(items.newBig)).toBe(true);
    expect(r.has(items.both)).toBe(false);
  });

  it("reports when the whole plan is over maxBytes", async () => {
    const { vault } = await setup();
    const plan = await vault.planBackup({ ...DEFAULT_BACKUP_POLICY, maxBytes: 20_000 }, now);
    expect(plan.tooLarge).toEqual({ total: plan.totalBytes, limit: 20_000 });
  });
});
