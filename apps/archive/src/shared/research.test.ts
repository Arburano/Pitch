import { InvalidKey, MissingKey, NetworkError, QuotaExceeded } from "@study/providers";
import { MemoryFs, Vault } from "@study/vault";
import { describe, expect, it } from "vitest";
import { PrivateItem } from "./processing";
import {
  aiProblem,
  answerParts,
  askArchive,
  factCheckItem,
  mockResearchDeps,
  newRefs,
  problemText,
  readFactCheck,
  runFactCheck,
  runResearch,
} from "./research";

const deps = () => mockResearchDeps({ delayMs: 0 });

async function seeded() {
  const vault = new Vault(new MemoryFs(), "/Inbox", { deviceKind: "pc" });
  const open = await vault.createItem({
    text: "Sealed auction rules: every bidder submits one bid.",
  });
  const secret = await vault.createProject("Secret", { localOnly: true });
  const hidden = await vault.createItem({ text: "Sealed auction private plan: bid five hundred." });
  await vault.setProjects(hidden.item.id, [secret.id]);
  return {
    vault,
    open: open.item.id,
    hidden: hidden.item.id,
    projects: await vault.listProjects(),
  };
}

describe("ai problems", () => {
  it("maps provider errors like the process summary", () => {
    const until = new Date("2026-12-12T08:30:00Z");
    expect(aiProblem(new MissingKey("x"))).toEqual({ kind: "needs_key" });
    expect(aiProblem(new InvalidKey("bad"))).toMatchObject({ kind: "key_rejected" });
    expect(aiProblem(new QuotaExceeded("q", until))).toEqual({ kind: "waiting_quota", until });
    expect(aiProblem(new NetworkError("down"))).toEqual({ kind: "offline", message: "down" });
    expect(aiProblem(new PrivateItem())).toEqual({ kind: "private" });
    expect(aiProblem(new Error("boom"))).toEqual({ kind: "error", message: "boom" });
    expect(problemText({ kind: "waiting_quota", until }, "en").key).toBe("ai.quota");
  });
});

describe("ask", () => {
  it("answers from passages and never sends private items", async () => {
    const s = await seeded();
    const entries = await s.vault.listItems();
    const r = await askArchive(deps().llm, "sealed auction", entries, s.projects);
    expect(r.passages.map((p) => p.id)).toEqual([s.open]);
    expect(r.answer).toContain("[1]");
  });

  it("makes no model call when nothing matches", async () => {
    const s = await seeded();
    let calls = 0;
    const llm = {
      model: "x",
      generateJson: async () => {
        calls++;
        return {};
      },
    };
    const r = await askArchive(llm, "zebra", await s.vault.listItems(), s.projects);
    expect(r).toEqual({ question: "zebra", passages: [], answer: "" });
    expect(calls).toBe(0);
  });

  it("splits [n] markers and keeps out-of-range ones as text", () => {
    expect(answerParts("A [1] b [3] c [2]", 2)).toEqual([
      { text: "A " },
      { ref: 1 },
      { text: " b [3] c " },
      { ref: 2 },
    ]);
  });
});

describe("research", () => {
  it("reports stages and findings with sources", async () => {
    const s = await seeded();
    const stages: string[] = [];
    const r = await runResearch(
      deps(),
      "sealed auction",
      await s.vault.listItems(),
      s.projects,
      (x) => stages.push(x),
    );
    expect(stages).toEqual(["planning", "searching", "writing"]);
    expect(r.sources.length).toBeGreaterThan(0);
    expect(r.findings[0]?.sources).toEqual([1]);
    expect(r.archive).toHaveLength(1);
  });
});

describe("fact check", () => {
  it("checks pasted text", async () => {
    const stages: string[] = [];
    const r = await runFactCheck(
      deps(),
      "The Eiffel Tower is in Paris. It was finished in 1889. It is red.",
      (x) => stages.push(x),
    );
    expect(stages).toEqual(["claims", "searching", "judging"]);
    expect(r.claims.map((c) => c.verdict)).toEqual(["supported", "mixed", "unverified"]);
  });

  it("saves the report in the item's factcheck.json and overwrites on check again", async () => {
    const s = await seeded();
    expect(await readFactCheck(s.vault, s.open)).toBeNull();
    await factCheckItem(deps(), s.vault, s.open);
    const saved = await readFactCheck(s.vault, s.open);
    expect(saved?.claims.length).toBeGreaterThan(0);
    expect(saved?.checkedAt.getTime()).toBeGreaterThan(0);
    await factCheckItem(deps(), s.vault, s.open);
    const again = await readFactCheck(s.vault, s.open);
    expect(again?.checkedAt.getTime()).toBeGreaterThanOrEqual(saved?.checkedAt.getTime() ?? 0);
  });

  it("refuses local-only items without calling the model", async () => {
    const s = await seeded();
    const d = deps();
    let calls = 0;
    const guarded = {
      ...d,
      llm: {
        model: "x",
        generateJson: async (r: Parameters<typeof d.llm.generateJson>[0]) => {
          calls++;
          return d.llm.generateJson(r);
        },
      },
    };
    await expect(factCheckItem(guarded, s.vault, s.hidden)).rejects.toBeInstanceOf(PrivateItem);
    expect(calls).toBe(0);
    expect(await readFactCheck(s.vault, s.hidden)).toBeNull();
  });
});

describe("newRefs", () => {
  it("skips numbers the text already cites and duplicates", () => {
    expect(newRefs("Bids are hidden [1].", [1, 2, 2])).toEqual([2]);
    expect(newRefs("Plain", [3, 1])).toEqual([3, 1]);
  });
});
