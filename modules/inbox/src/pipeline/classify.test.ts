import { readFileSync } from "node:fs";
import { type Llm, QuotaExceeded } from "@study/providers";
import { MemoryFs, Vault } from "@study/vault";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CLASSIFY_DISMISSED,
  type Classifier,
  type ClassifyRequest,
  type ClassifyResult,
  ClassifyRunner,
  decide,
  GeminiFlashClassifier,
} from "./classify";
import { StepQueue } from "./stepQueue";

interface Case {
  id: string;
  input: {
    options?: string[];
    choice?: Record<string, number> | null;
    also?: Record<string, number> | null;
    neighborTop2?: string[] | null;
    manualTopic?: string;
  };
  expected: { status: string; proposeNew?: boolean; projects: unknown[]; candidates?: unknown[] };
}

const fixture = JSON.parse(
  readFileSync(new URL("../../../../docs/port/fixtures/auto-topics.json", import.meta.url), "utf8"),
) as { decision_cases: Case[] };

describe("decide (fixtures)", () => {
  for (const c of fixture.decision_cases) {
    if (c.input.manualTopic !== undefined) continue; // covered by the runner test
    // The kNN gate is disabled, so cases that rely on it blocking are checked with it enabled below.
    const gateBlocks = c.id === "knn-gate-blocks-below-0.90" || c.id === "knn-gate-blocks-at-0.89";
    it(c.id, () => {
      const d = decide(
        {
          options: c.input.options ?? [],
          choice: c.input.choice ?? null,
          also: c.input.also ?? null,
          neighborTop2: c.input.neighborTop2 ?? null,
        },
        gateBlocks ? true : undefined,
      );
      expect(d.status).toBe(c.expected.status);
      expect(d.proposeNew).toBe(c.expected.proposeNew);
      expect(d.projects).toEqual(c.expected.projects);
      expect(d.candidates).toEqual(c.expected.candidates);
    });
  }

  it("is disabled by default: gate cases auto-assign", () => {
    const d = decide({
      options: ["a", "b"],
      choice: { a: 0.8, b: 0.05, __new__: 0.02 },
      neighborTop2: ["b", "c"],
    });
    expect(d.status).toBe("done");
  });
});

class FakeClassifier implements Classifier {
  calls: ClassifyRequest[] = [];
  constructor(private readonly answer: (r: ClassifyRequest) => ClassifyResult) {}
  async classify(req: ClassifyRequest) {
    this.calls.push(req);
    return this.answer(req);
  }
}

const sure = (id: string) => () => ({
  choice: { [id]: 0.95, __new__: 0.01 },
  also: {},
  model: "fake",
});

describe("ClassifyRunner", () => {
  let vault: Vault;
  beforeEach(() => {
    vault = new Vault(new MemoryFs(), "/Inbox", {
      deviceKind: "phone",
      clock: () => new Date("2026-12-06T10:00:00Z"),
    });
  });
  const queue = (c: Classifier) => new StepQueue({ vault, runner: new ClassifyRunner(vault, c) });
  const enriched = async (text: string, projectId?: string) => {
    const item = (await vault.createItem({ text, ...(projectId ? { projectId } : {}) })).item;
    await vault.setStep(item.id, "enrich", "done");
    return item;
  };

  it("assigns the topic by ai and keeps candidates", async () => {
    const topic = await vault.createProject("Shows", { description: "TV shows" });
    await vault.createProject("Secret", { localOnly: true, description: "private words" });
    const item = await enriched("blind auction show");
    const c = new FakeClassifier(sure(topic.id));
    await queue(c).run();
    const saved = await vault.readItem(item.id);
    expect(saved?.status.classify).toBe("done");
    expect(saved?.json.projects).toEqual([
      { id: topic.id, primary: true, by: "ai", confidence: 0.95 },
    ]);
    expect(saved?.json.candidates).toHaveLength(2);
    expect(c.calls[0]?.options.map((o) => o.id)).toEqual([topic.id]);
    expect(JSON.stringify(c.calls)).not.toContain("private words");
  });

  it("writes candidates and no project on needs_review", async () => {
    const a = await vault.createProject("A");
    await vault.createProject("B");
    const item = await enriched("something vague");
    await queue(
      new FakeClassifier(() => ({ choice: { [a.id]: 0.5, __new__: 0.1 }, model: "f" })),
    ).run();
    const saved = await vault.readItem(item.id);
    expect(saved?.status.classify).toBe("needs_review");
    expect(saved?.json.projects).toEqual([]);
    expect(((saved?.json.candidates as unknown[] | undefined) ?? []).length).toBeGreaterThan(0);
  });

  it("waits for enrich and for topics; skips user topics and private items", async () => {
    const item = (await vault.createItem({ text: "pending enrich" })).item;
    const c = new FakeClassifier(sure("x"));
    await queue(c).run();
    expect(c.calls).toHaveLength(0);
    await vault.setStep(item.id, "enrich", "done");
    await queue(c).run(); // no topics yet
    expect(c.calls).toHaveLength(0);
    expect((await vault.readItem(item.id))?.status.classify).toBe("pending");

    const topic = await vault.createProject("T");
    const manual = await enriched("manual", topic.id);
    const secret = await vault.createProject("Secret", { localOnly: true });
    const priv = await enriched("private", secret.id);
    await queue(c).run();
    expect((await vault.readItem(manual.id))?.status.classify).toBe("skipped");
    expect((await vault.readItem(priv.id))?.status.classify).toBe("skipped");
    expect(c.calls.map((r) => r.itemId)).toEqual([item.id]);
  });

  it("does not overwrite a user topic set during the call", async () => {
    const a = await vault.createProject("A");
    const b = await vault.createProject("B");
    const item = await enriched("text");
    const c: Classifier = {
      classify: async () => {
        await vault.setProjects(item.id, [b.id]);
        return { choice: { [a.id]: 0.95, __new__: 0.01 }, model: "f" };
      },
    };
    await queue(c).run();
    const saved = await vault.readItem(item.id);
    expect(saved?.status.classify).toBe("skipped");
    expect(saved?.json.projects).toEqual([{ id: b.id, primary: true, by: "user" }]);
  });

  it("never re-runs classify for dismissed suggestions, but does after a retry", async () => {
    const a = await vault.createProject("A");
    const item = await enriched("vague");
    const c = new FakeClassifier(() => ({ choice: { [a.id]: 0.5, __new__: 0.1 }, model: "f" }));
    await queue(c).run();
    await vault.setStep(item.id, "classify", "skipped", {
      error: CLASSIFY_DISMISSED,
      changes: { candidates: [] },
    });
    await queue(c).run();
    await queue(c).run();
    expect(c.calls).toHaveLength(1);
    const saved = await vault.readItem(item.id);
    expect(saved?.status.classify).toBe("skipped");
    expect(saved?.json.candidates).toEqual([]);
    await vault.setStep(item.id, "classify", "pending");
    await queue(c).run();
    expect(c.calls).toHaveLength(2);
  });

  it("marks waiting_quota on quota errors", async () => {
    const topic = await vault.createProject("T");
    const item = await enriched("text");
    const c: Classifier = {
      classify: async () => {
        throw new QuotaExceeded("limit", new Date("2026-12-06T11:00:00Z"));
      },
    };
    const out = await queue(c).run();
    expect(out.kind).toBe("waiting_quota");
    expect((await vault.readItem(item.id))?.status.classify).toBe("waiting_quota");
    expect(topic.id).toBeTruthy();
  });
});

describe("GeminiFlashClassifier", () => {
  it("clamps values, ignores unknown ids and fills missing ones", async () => {
    const llm: Llm = {
      model: "m",
      generateJson: async () => ({
        choice: { a: 1.5, zzz: 0.9, __new__: -1 },
        also: { a: 0.8, zzz: 1, b: "x" },
      }),
    };
    const r = await new GeminiFlashClassifier(llm).classify({
      itemId: "i",
      options: [
        { id: "a", name: "A", description: "" },
        { id: "b", name: "B", description: "" },
      ],
    });
    expect(r.choice).toEqual({ a: 1, __new__: 0, b: 0 });
    expect(r.also).toEqual({ a: 0.8 });
  });
});
