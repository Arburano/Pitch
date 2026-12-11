import { MemoryFs, Vault } from "@study/vault";
import { describe, expect, it } from "vitest";
import { activity, find, listEntries } from "./lists";

async function vaultWith() {
  let now = new Date(2026, 11, 1, 10);
  const vault = new Vault(new MemoryFs(), "/Inbox", { deviceKind: "pc", clock: () => now });
  const topic = await vault.createProject("Show");
  const a = await vault.createItem({ text: "Blind auction rules", note: "for episode 2" });
  now = new Date(2026, 11, 11, 9);
  const b = await vault.createItem({ text: "https://youtube.com/post/Ugkx1" });
  await vault.setPinned(b.item.id, true);
  await vault.setProjects(a.item.id, [topic.id]);
  return { vault, topic, now };
}

describe("lists", () => {
  it("bookmarks, all, without a topic and topics", async () => {
    const { vault, topic } = await vaultWith();
    const entries = await vault.listItems();
    expect(listEntries(entries, "all")).toHaveLength(2);
    expect(listEntries(entries, "bookmarks").map((e) => e.item.url)).toEqual([
      "https://youtube.com/post/Ugkx1",
    ]);
    expect(listEntries(entries, "none")).toHaveLength(1);
    expect(listEntries(entries, `topic:${topic.id}`)[0]?.text).toBe("Blind auction rules");
  });

  it("counts the last 14 days, today last", async () => {
    const { vault, now } = await vaultWith();
    const counts = activity(await vault.listItems(), now);
    expect(counts).toHaveLength(14);
    expect(counts[13]).toBe(1);
    expect(counts[3]).toBe(1);
    expect(counts.reduce((a, b) => a + b)).toBe(2);
  });

  it("finds items containing every word, case-insensitively", async () => {
    const { vault } = await vaultWith();
    const entries = await vault.listItems();
    expect(find(entries, "AUCTION episode")).toHaveLength(1);
    expect(find(entries, "youtube")).toHaveLength(1);
    expect(find(entries, "auction youtube")).toHaveLength(0);
    expect(find(entries, "  ")).toHaveLength(0);
  });
});
