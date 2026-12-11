import { describe, expect, it } from "vitest";
import { mergeItem } from "./conflicts";
import { MemoryFs } from "./memory";
import { Vault } from "./vault";

describe("sync conflicts", () => {
  it("merges fields by their timestamps and steps by progress", () => {
    const main = {
      id: "a",
      pinned: true,
      userNote: "old",
      status: { fetch: "done", enrich: "pending" },
      media: [{ file: "media/a.jpg", sha256: "1" }],
      fields: { pinned: "2026-12-11T10:00:00Z", userNote: "2026-12-11T09:00:00Z" },
    };
    const other = {
      id: "a",
      pinned: false,
      userNote: "new",
      status: { fetch: "pending", enrich: "done" },
      media: [{ file: "media/b.mp4", sha256: "2" }],
      fields: { pinned: "2026-12-11T08:00:00Z", userNote: "2026-12-11T11:00:00Z" },
    };
    expect(mergeItem(main, other)).toMatchObject({
      pinned: true,
      userNote: "new",
      status: { fetch: "done", enrich: "done" },
      media: [{ file: "media/a.jpg" }, { file: "media/b.mp4" }],
      fields: { pinned: "2026-12-11T10:00:00Z", userNote: "2026-12-11T11:00:00Z" },
    });
  });

  it("resolves conflict copies inside the vault", async () => {
    const fs = new MemoryFs();
    let now = new Date("2026-12-11T10:00:00Z");
    const vault = new Vault(fs, "/Inbox", { deviceKind: "pc", clock: () => now });
    const r = await vault.createItem({ text: "note" });
    now = new Date("2026-12-11T11:00:00Z");
    const conflict = { ...r.item.json, pinned: true, fields: { pinned: now.toISOString() } };
    await fs.seed(
      `${r.item.dirPath}/item.sync-conflict-20261211-110000-ABCDEFG.json`,
      JSON.stringify(conflict),
    );
    expect(await vault.resolveConflicts()).toBe(1);
    expect((await vault.readItem(r.item.id))?.pinned).toBe(true);
    expect((await fs.list(r.item.dirPath)).map((f) => f.name).sort()).toEqual([
      "item.json",
      "raw.txt",
    ]);
  });
});
