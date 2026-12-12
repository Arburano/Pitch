import { DEFAULT_BACKUP_POLICY, listBackupFiles, MemoryFs, NO_TOPIC, Vault } from "@study/vault";
import { describe, expect, it } from "vitest";
import {
  customTopicCount,
  decodeOption,
  encodeOption,
  formatBytes,
  MAX_SIZE_OPTIONS,
  relativeTime,
  setTopicRule,
  topicRows,
  topicUsage,
} from "./backupView";

const NOW = new Date("2026-12-12T10:00:00Z");

describe("backupView", () => {
  it("formats sizes and encodes options", () => {
    expect(formatBytes(250 * 1024 * 1024, "en")).toBe("250 MB");
    expect(formatBytes(1.5 * 1024 ** 3, "en")).toBe("1.5 GB");
    expect(formatBytes(512, "en")).toBe("512 byte");
    for (const v of MAX_SIZE_OPTIONS) expect(decodeOption(encodeOption(v))).toBe(v);
  });

  it("says how long ago the last backup was", () => {
    expect(relativeTime(undefined, NOW, "en")).toBe(null);
    expect(relativeTime("nope", NOW, "en")).toBe(null);
    expect(relativeTime(new Date(NOW.getTime() - 2 * 3_600_000).toISOString(), NOW, "en")).toBe(
      "2 hours ago",
    );
    expect(relativeTime(new Date(NOW.getTime() - 86_400_000).toISOString(), NOW, "en")).toBe(
      "yesterday",
    );
  });

  it("drops a topic rule that is back to default", () => {
    let p = setTopicRule(DEFAULT_BACKUP_POLICY, "t1", { include: false });
    p = setTopicRule(p, NO_TOPIC, { limitBytes: 50, periodDays: 7 });
    expect(p.topics.t1).toEqual({ include: false, limitBytes: null, periodDays: null });
    expect(customTopicCount(p)).toBe(2);
    p = setTopicRule(p, "t1", { include: true });
    expect(p.topics.t1).toBeUndefined();
    expect(customTopicCount(p)).toBe(1);
  });

  it("sums planned and total size per topic, with No topic last", async () => {
    const fs = new MemoryFs();
    const clock = { now: new Date(NOW.getTime() - 100 * 86_400_000) };
    const vault = new Vault(fs, "/Inbox", { deviceKind: "pc", clock: () => clock.now });
    const b = await vault.createProject("Beta");
    const a = await vault.createProject("Alpha");
    const old = await vault.createItem({ text: "old alpha note" });
    await vault.setProjects(old.item.id, [a.id]);
    clock.now = NOW;
    const fresh = await vault.createItem({ text: "fresh alpha note" });
    await vault.setProjects(fresh.item.id, [a.id]);
    await vault.createItem({ text: "loose note" });

    const policy = setTopicRule(DEFAULT_BACKUP_POLICY, a.id, { periodDays: 30 });
    const [entries, projects, files, plan] = await Promise.all([
      vault.listItems(),
      vault.listProjects(),
      listBackupFiles(fs, "/Inbox"),
      vault.planBackup(policy, NOW),
    ]);
    const u = topicUsage(entries, projects, files, plan, "/Inbox");
    expect(u[a.id]?.total).toBeGreaterThan(0);
    expect(u[a.id]?.planned).toBeGreaterThan(0);
    expect(u[a.id]?.planned).toBeLessThan(u[a.id]?.total ?? 0);
    expect(u[NO_TOPIC]?.planned).toBe(u[NO_TOPIC]?.total);
    expect(u[b.id]).toBeUndefined();

    expect(topicRows(projects, policy, "en").map((r) => r.name)).toEqual(["Alpha", "Beta", null]);
    expect(topicRows(projects, policy, "en")[0]?.rule.periodDays).toBe(30);
  });
});
