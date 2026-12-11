import { ItemEntry, MemoryFs, Vault } from "@study/vault";
import { describe, expect, it } from "vitest";
import { dateLabel, dayLabel, groupByDay, hostOf, kindIcon } from "./feed";

const words = { today: "Today", yesterday: "Yesterday" };

describe("feed", () => {
  it("labels days like the Flutter feed", () => {
    const now = new Date(2026, 11, 11, 15);
    expect(dayLabel(new Date(2026, 11, 11, 1), now, "en", words)).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 10, 23), now, "en", words)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 11, 7), now, "en", words)).toBe("Monday");
    expect(dayLabel(new Date(2026, 11, 7), now, "uk", words)).toBe("Понеділок");
    expect(dateLabel(new Date(2026, 11, 6), now, "en")).toBe("Dec 6");
    expect(dateLabel(new Date(2025, 11, 6), now, "en")).toBe("Dec 6, 2025");
  });

  it("groups newest-first entries into day sections", async () => {
    let now = new Date(2026, 11, 10, 9);
    const vault = new Vault(new MemoryFs(), "/Inbox", { deviceKind: "pc", clock: () => now });
    await vault.createItem({ text: "a" });
    now = new Date(2026, 11, 11, 9);
    await vault.createItem({ text: "b" });
    await vault.createItem({ text: "c" });
    const sections = groupByDay(await vault.listItems(), now, "en", words);
    expect(sections.map((s) => [s.label, s.entries.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
    ]);
    expect(sections[0]?.entries[0]).toBeInstanceOf(ItemEntry);
  });

  it("derives hosts and icons", () => {
    expect(hostOf("https://www.youtube.com/watch?v=1")).toBe("youtube.com");
    expect(hostOf(undefined)).toBeNull();
    expect(kindIcon("video")).toBe("smart_display");
    expect(kindIcon("weird")).toBe("notes");
  });
});
