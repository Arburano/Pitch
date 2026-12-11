import { MemoryCounterStore } from "@study/core";
import { BadResponse, type Llm, MissingKey, QuotaExceeded } from "@study/providers";
import { MemoryFs, Vault } from "@study/vault";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanEnrich, EnrichRunner } from "./enrich";
import { RETRY_DELAYS_MS, retryKey, StepQueue } from "./stepQueue";

class FakeLlm implements Llm {
  readonly model = "fake";
  readonly prompts: string[] = [];
  constructor(private readonly answer: (prompt: string) => Record<string, unknown>) {}
  async generateJson(req: { prompt: string }) {
    this.prompts.push(req.prompt);
    return this.answer(req.prompt);
  }
}

const good = () => ({
  title: "  Blind auction  ",
  summary: "Players bid without seeing the lot.",
  keyPoints: ["Bids are hidden", 42],
  tags: ["#Auction", "auction", "Game Show"],
  contentType: "idea",
  language: "EN",
});

const article =
  "A long enough text about a blind auction game show where players bid on containers they cannot see.";

describe("enrich", () => {
  let vault: Vault;
  let now: Date;
  let retries: MemoryCounterStore;

  beforeEach(() => {
    now = new Date("2026-12-06T10:00:00Z");
    vault = new Vault(new MemoryFs(), "/Inbox", { deviceKind: "phone", clock: () => now });
    retries = new MemoryCounterStore();
  });

  const queue = (llm: Llm, done?: string[]) =>
    new StepQueue({
      vault,
      runner: new EnrichRunner(vault, llm),
      retries,
      clock: () => now,
      ...(done ? { onItemDone: (id: string) => done.push(id) } : {}),
    });

  it("normalises tags, language and drops bad values", () => {
    const ai = cleanEnrich(good());
    expect(ai.title).toBe("Blind auction");
    expect(ai.tags).toEqual(["auction", "game show"]);
    expect(ai.keyPoints).toEqual(["Bids are hidden"]);
    expect(ai.language).toBe("en");
    expect(cleanEnrich({ ...good(), contentType: "meme" })).not.toHaveProperty("contentType");
    expect(() => cleanEnrich({ title: "x" })).toThrow(BadResponse);
  });

  it("enriches text items and leaves bare links for fetch", async () => {
    const text = (await vault.createItem({ text: article, note: "for the show" })).item;
    const link = (await vault.createItem({ text: "https://example.com/post/1" })).item;
    const llm = new FakeLlm(good);
    const done: string[] = [];
    expect((await queue(llm, done).run()).kind).toBe("done");
    expect(done).toEqual([text.id]);
    expect(llm.prompts[0]).toContain("User note: for the show");
    const saved = await vault.readItem(text.id);
    expect(saved?.status.enrich).toBe("done");
    expect(saved?.aiTitle).toBe("Blind auction");
    expect(saved?.tags).toEqual(["auction", "game show"]);
    expect((saved?.json.fields as Record<string, string> | undefined)?.ai).toBeDefined();
    expect((await vault.readItem(link.id))?.status.enrich).toBe("pending");
  });

  it("skips local-only topics without calling the model, and runs once it is off", async () => {
    const project = await vault.createProject("Secret", { localOnly: true });
    const item = (await vault.createItem({ text: article, projectId: project.id })).item;
    const llm = new FakeLlm(good);
    await queue(llm).run();
    expect(llm.prompts).toEqual([]);
    expect((await vault.readItem(item.id))?.status.enrich).toBe("skipped");
    await vault.setProjectLocalOnly(project.id, false);
    await queue(llm).run();
    expect(llm.prompts).toHaveLength(1);
    expect((await vault.readItem(item.id))?.status.enrich).toBe("done");
  });

  it("stops on quota and marks the item waiting_quota", async () => {
    const item = (await vault.createItem({ text: article })).item;
    const retryAt = new Date("2026-12-07T08:00:00Z");
    const out = await queue(
      new FakeLlm(() => {
        throw new QuotaExceeded("quota", retryAt);
      }),
    ).run();
    expect(out).toEqual({ kind: "waiting_quota", processed: 0, retryAt });
    expect((await vault.readItem(item.id))?.status.enrich).toBe("waiting_quota");
  });

  it("leaves items untouched without a key", async () => {
    const item = (await vault.createItem({ text: article })).item;
    const out = await queue(
      new FakeLlm(() => {
        throw new MissingKey("no key");
      }),
    ).run();
    expect(out.kind).toBe("needs_key");
    expect((await vault.readItem(item.id))?.status.enrich).toBe("pending");
  });

  it("fails one item with its error and goes on; a retry clears the error", async () => {
    const a = (await vault.createItem({ text: `${article} First.` })).item;
    const b = (await vault.createItem({ text: `${article} Second.` })).item;
    const out = await queue(
      new FakeLlm((p) => {
        if (p.includes("Second")) throw new BadResponse("garbage");
        return good();
      }),
    ).run();
    expect(out.processed).toBe(2);
    const failed = await vault.readItem(b.id);
    expect(failed?.status.enrich).toBe("failed");
    expect(failed?.errors.enrich).toBe("garbage");
    expect((await vault.readItem(a.id))?.status.enrich).toBe("done");
    await vault.setStep(b.id, "enrich", "pending");
    await queue(new FakeLlm(good)).run();
    const retried = await vault.readItem(b.id);
    expect(retried?.status.enrich).toBe("done");
    expect(retried?.errors).toEqual({});
  });

  it("retries a failed item after the backoff delay", async () => {
    const item = (await vault.createItem({ text: article })).item;
    const failing = new FakeLlm(() => {
      throw new BadResponse("garbage");
    });
    const first = await queue(failing).run();
    expect(first).toMatchObject({ kind: "done", nextRetryAt: new Date("2026-12-06T10:02:00Z") });
    now = new Date("2026-12-06T10:01:00Z");
    const llm = new FakeLlm(good);
    expect(await queue(llm).run()).toMatchObject({ nextRetryAt: new Date("2026-12-06T10:02:00Z") });
    expect(llm.prompts).toEqual([]);
    now = new Date("2026-12-06T10:02:00Z");
    await queue(llm).run();
    expect(llm.prompts).toHaveLength(1);
    expect((await vault.readItem(item.id))?.status.enrich).toBe("done");
    expect(retries.read(retryKey("enrich", item.id))).toBe(0);
  });

  it("gives up after the last delay until a manual retry", async () => {
    const item = (await vault.createItem({ text: article })).item;
    const failing = new FakeLlm(() => {
      throw new BadResponse("garbage");
    });
    await queue(failing).run();
    for (const delay of RETRY_DELAYS_MS) {
      now = new Date(now.getTime() + delay);
      await queue(failing).run();
    }
    expect(failing.prompts).toHaveLength(RETRY_DELAYS_MS.length + 1);
    now = new Date(now.getTime() + 30 * 86_400_000);
    const last = await queue(failing).run();
    expect(failing.prompts).toHaveLength(RETRY_DELAYS_MS.length + 1);
    expect(last).toEqual({ kind: "done", processed: 0 });
    expect((await vault.readItem(item.id))?.status.enrich).toBe("failed");
  });
});
