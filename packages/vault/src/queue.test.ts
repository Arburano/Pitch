import { beforeEach, describe, expect, it } from "vitest";
import { MemoryFs } from "./memory";
import { pickTask, Queue, type QueueTask } from "./queue";

describe("Queue", () => {
  let fs: MemoryFs;
  let now: Date;
  let pc: Queue;
  let phone: Queue;

  beforeEach(() => {
    fs = new MemoryFs();
    now = new Date("2026-12-11T10:00:00Z");
    pc = new Queue(fs, "/Inbox", { deviceId: "pc-1", deviceKind: "pc", clock: () => now });
    phone = new Queue(fs, "/Inbox", { deviceId: "phone-1", deviceKind: "phone", clock: () => now });
  });

  const later = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };

  it("hands a task to the device it is meant for", async () => {
    const t = await phone.enqueue({ type: "transcribe", runOn: "pc", itemId: "x" });
    expect(t).toMatchObject({ schemaVersion: 2, state: "pending", claimedBy: null });
    expect(await phone.claimNext()).toBeNull();
    const claimed = await pc.claimNext(["transcribe"]);
    expect(claimed).toMatchObject({ id: t.id, state: "claimed", claimedBy: "pc-1" });
    expect(await pc.claimNext()).toBeNull();
    await pc.setProgress(t.id, 0.5, "half");
    expect(await pc.complete(t.id)).toMatchObject({ state: "done", progress: 1 });
  });

  it("ignores task types the executor does not know", async () => {
    await pc.enqueue({ type: "web_search", runOn: "any" });
    expect(await pc.claimNext(["download"])).toBeNull();
    expect(await pc.claimNext(["web_search"])).not.toBeNull();
  });

  it("retries with growing delays, then fails", async () => {
    const t = await pc.enqueue({ type: "download", runOn: "any" });
    await pc.claim(t.id);
    const r1 = await pc.fail(t.id, "timeout", { retry: true });
    expect(r1).toMatchObject({
      state: "pending",
      attempts: 1,
      notBefore: "2026-12-11T10:01:00.000Z",
    });
    expect(await pc.claimNext()).toBeNull();
    later(60_000);
    await pc.claimNext();
    expect(await pc.fail(t.id, "timeout", { retry: true })).toMatchObject({ attempts: 2 });
    later(5 * 60_000);
    await pc.claimNext();
    await pc.fail(t.id, "timeout", { retry: true });
    later(30 * 60_000);
    await pc.claimNext();
    expect(await pc.fail(t.id, "timeout", { retry: true })).toMatchObject({
      state: "failed",
      attempts: 4,
    });
    const again = await pc.retry(t.id);
    expect(again.state).toBe("pending");
    expect(again.notBefore).toBeUndefined();
  });

  it("lets another device take over a stale claim", async () => {
    const t = await pc.enqueue({ type: "notify", runOn: "any" });
    await pc.claim(t.id);
    expect(await phone.claim(t.id)).toBeNull();
    later(31 * 60_000);
    expect(await phone.claim(t.id)).toMatchObject({ claimedBy: "phone-1" });
  });

  it("merges Syncthing conflict copies toward the furthest state", async () => {
    const t = await pc.enqueue({ type: "notify", runOn: "phone", title: "Plan changed" });
    later(1000);
    const done: QueueTask = { ...t, state: "done", updatedAt: now.toISOString() };
    await fs.seed(
      `/Inbox/queue/${t.id}.sync-conflict-20261211-100001-ABCDEFG.json`,
      JSON.stringify(done),
    );
    const [only] = await pc.list();
    expect(only?.state).toBe("done");
    expect((await fs.list("/Inbox/queue")).map((f) => f.name)).toEqual([`${t.id}.json`]);
    expect(pickTask({ ...t, state: "claimed" }, t).state).toBe("claimed");
  });

  it("purges finished tasks after a week", async () => {
    const t = await pc.enqueue({ type: "notify", runOn: "any" });
    await pc.complete(t.id);
    later(8 * 86_400_000);
    expect(await pc.purgeFinished()).toBe(1);
    expect(await pc.list()).toEqual([]);
  });
});
