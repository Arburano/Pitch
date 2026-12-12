import { describe, expect, it } from "vitest";
import { MemoryFs } from "./memory";
import { Vault } from "./vault";

describe("MemoryFs", () => {
  it("runs the vault the same way as on disk", async () => {
    const fs = new MemoryFs();
    await fs.seed("/src/a.txt", "hello");
    let now = new Date("2026-12-06T10:00:00Z");
    const vault = new Vault(fs, "/Inbox", { deviceKind: "pc", clock: () => now });
    const a = await vault.createItem({ files: [{ path: "/src/a.txt", name: "a.txt" }] });
    now = new Date("2026-12-06T11:00:00Z");
    const b = await vault.createItem({ text: "https://example.com/x" });
    expect((await vault.listItems()).map((e) => e.item.id)).toEqual([b.item.id, a.item.id]);
    expect(a.item.media[0]?.sha256).toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    );
    await vault.deleteItem(a.item.id);
    expect(await fs.exists(`/Inbox/trash/${a.item.id}/raw.txt`)).toBe(false);
    expect(await fs.exists(`/Inbox/trash/${a.item.id}/media/a.txt`)).toBe(true);
    await vault.restoreItem(a.item.id);
    expect(await vault.listItems()).toHaveLength(2);
  });

  it("reads bytes as a copy", async () => {
    const fs = new MemoryFs();
    await fs.seed("/a.bin", new Uint8Array([1, 2, 3]));
    const bytes = await fs.readBytes("/a.bin");
    expect([...bytes]).toEqual([1, 2, 3]);
    bytes[0] = 9;
    expect([...(await fs.readBytes("/a.bin"))]).toEqual([1, 2, 3]);
    await expect(fs.readBytes("/missing")).rejects.toThrow("ENOENT");
  });
});
