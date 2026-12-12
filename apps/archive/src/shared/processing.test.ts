import { ClassifyRunner, StepQueue } from "@study/inbox";
import { type HttpClient, NetworkError, response } from "@study/providers";
import { MemoryFs, Vault } from "@study/vault";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArchivePlatform } from "../platform";
import {
  acceptTopicSuggestion,
  DEFAULT_PREFS,
  dismissTopicSuggestions,
  inPrivateTopic,
  isScriptUrl,
  keepOptions,
  LocalCounterStore,
  languageName,
  processAll,
  readPrefs,
  resetRetries,
  summarizeProcess,
  toggleKeep,
  writePrefs,
} from "./processing";

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  };
}

describe("processing settings", () => {
  it("prefs default, round-trip and ignore junk", () => {
    const s = memoryStorage();
    expect(readPrefs(s)).toEqual(DEFAULT_PREFS);
    const custom = {
      autoProcess: false,
      model: "flashLite" as const,
      translateKeep: ["uk"],
      translateTo: "en" as const,
    };
    writePrefs(custom, s);
    expect(readPrefs(s)).toEqual(custom);
    // Old stored prefs without translate fields get the defaults.
    s.setItem("archive.prefs", '{"autoProcess":false,"model":"flashLite"}');
    expect(readPrefs(s)).toEqual({
      ...DEFAULT_PREFS,
      autoProcess: false,
      model: "flashLite",
    });
    s.setItem("archive.prefs", '{"autoProcess":"yes","model":"pro"}');
    expect(readPrefs(s)).toEqual(DEFAULT_PREFS);
    s.setItem("archive.prefs", "{broken");
    expect(readPrefs(s)).toEqual(DEFAULT_PREFS);
  });

  it("counters live under a prefix and zero removes the entry", () => {
    const s = memoryStorage();
    const c = new LocalCounterStore("archive.counters.", s);
    c.write("gemini", 3);
    expect(c.read("gemini")).toBe(3);
    expect(s.m.get("archive.counters.gemini")).toBe("3");
    c.write("gemini", 0);
    expect(s.m.size).toBe(0);
  });

  it("accepts only Apps Script web app URLs", () => {
    expect(isScriptUrl("https://script.google.com/macros/s/AKfy-cb_1/exec")).toBe(true);
    expect(isScriptUrl("http://script.google.com/macros/s/AKfy/exec")).toBe(false);
    expect(isScriptUrl("https://evil.example/macros/s/AKfy/exec")).toBe(false);
    expect(isScriptUrl("https://script.google.com/macros/s/AKfy/dev")).toBe(false);
    expect(isScriptUrl("not a url")).toBe(false);
  });

  it("summary names the most important reason to stop", () => {
    const retryAt = new Date("2026-12-12T08:00:00Z");
    expect(
      summarizeProcess({
        fetch: { kind: "done", processed: 2 },
        enrich: { kind: "done", processed: 1 },
      }),
    ).toEqual({ kind: "done", processed: 3, translated: 0 });
    expect(
      summarizeProcess({
        fetch: { kind: "done", processed: 1 },
        translate: { kind: "done", translated: 4 },
      }),
    ).toEqual({ kind: "done", processed: 1, translated: 4 });
    expect(
      summarizeProcess({
        enrich: { kind: "done", processed: 1 },
        translate: { kind: "needs_key", translated: 0 },
      }),
    ).toEqual({ kind: "needs_key" });
    expect(
      summarizeProcess({
        fetch: { kind: "offline", processed: 0, message: "no network" },
        enrich: { kind: "needs_key", processed: 0 },
      }),
    ).toEqual({ kind: "needs_key" });
    expect(
      summarizeProcess({
        fetch: { kind: "done", processed: 1 },
        enrich: { kind: "waiting_quota", processed: 0, retryAt },
      }),
    ).toEqual({ kind: "waiting_quota", until: retryAt });
    expect(
      summarizeProcess({
        enrich: { kind: "key_rejected", processed: 0, message: "API key not valid" },
      }),
    ).toEqual({ kind: "key_rejected", message: "API key not valid" });
  });
});

describe("item actions", () => {
  it("resetRetries zeroes only that step counter", () => {
    const s = memoryStorage();
    s.setItem("archive.retries.retry.fetch.a", "3");
    s.setItem("archive.retries.retry.enrich.a", "2");
    resetRetries("fetch", "a", s);
    expect(s.m.has("archive.retries.retry.fetch.a")).toBe(false);
    expect(s.m.get("archive.retries.retry.enrich.a")).toBe("2");
  });
  it("inPrivateTopic checks local-only topics", () => {
    const projects = [
      { id: "p1", localOnly: true },
      { id: "p2", localOnly: false },
    ] as never;
    expect(inPrivateTopic(["p2", "p1"], projects)).toBe(true);
    expect(inPrivateTopic(["p2"], projects)).toBe(false);
    expect(inPrivateTopic([], projects)).toBe(false);
  });
});

describe("processAll", () => {
  const paragraph =
    "The blind auction is a game show format where players bid on containers whose contents they cannot see before the hammer falls. ";
  const page = `<html><head><meta property="og:title" content="Blind auctions explained"></head>
<body><article><h1>Blind auctions explained</h1><p>${paragraph.repeat(5)}</p></article></body></html>`;
  const enriched = {
    title: "Blind auctions",
    summary: "Players bid without seeing the lot.",
    keyPoints: ["Bids are hidden"],
    tags: ["auction"],
    contentType: "idea",
    language: "en",
  };
  const gemini = (text: string) =>
    response(
      200,
      JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] }),
      { "content-type": "application/json" },
      "https://generativelanguage.googleapis.com/",
    );

  let vault: Vault;
  let gemCalls: number;

  beforeEach(() => {
    const store = memoryStorage();
    vi.stubGlobal("localStorage", store);
    vault = new Vault(new MemoryFs(), "/Inbox", { deviceKind: "pc" });
    gemCalls = 0;
  });
  afterEach(() => vi.unstubAllGlobals());

  const platformWith = (
    gem: () => Promise<ReturnType<typeof gemini>>,
    geminiKey: string | null = "key",
  ) => {
    const http: HttpClient = {
      request: async ({ url }) => {
        if (url.includes("generativelanguage")) {
          gemCalls++;
          return gem();
        }
        return response(200, page, { "content-type": "text/html" }, url);
      },
    };
    return {
      mock: true,
      fs: new MemoryFs(),
      http,
      secrets: { get: async (k: string) => (k === "gemini.key" ? geminiKey : null) },
    } as unknown as ArchivePlatform;
  };

  const stops: [string, () => Promise<ReturnType<typeof gemini>>, string | null][] = [
    [
      "quota",
      async () => response(429, JSON.stringify({ error: { message: "quota" } }), {}, "https://x/"),
      "key",
    ],
    ["missing key", async () => gemini("{}"), null],
    [
      "offline",
      async () => {
        throw new NetworkError("no network");
      },
      "key",
    ],
  ];

  it.each(stops)("runs steps in order and skips translate after %s", async (_n, gem, key) => {
    const p = platformWith(gem, key);
    await vault.createItem({ text: "https://example.com/a" });
    const r = await processAll(p, vault, DEFAULT_PREFS);
    expect(Object.keys(r)).toEqual(["fetch", "transcribe", "enrich", "classify"]);
    expect(r.enrich?.kind).not.toBe("done");
  });

  it("runs translate last when every step finished", async () => {
    const p = platformWith(async () => gemini(JSON.stringify(enriched)));
    await vault.createItem({ text: "https://example.com/a" });
    const r = await processAll(p, vault, DEFAULT_PREFS);
    expect(Object.keys(r)).toEqual(["fetch", "transcribe", "enrich", "classify", "translate"]);
    expect(r.translate).toMatchObject({ kind: "done", translated: 0 });
  });

  it("does not hold a page item back waiting for a transcript", async () => {
    const p = platformWith(async () => gemini(JSON.stringify(enriched)));
    const { item } = await vault.createItem({ text: "https://example.com/a" });
    await processAll(p, vault, DEFAULT_PREFS);
    const e = await vault.readEntry(item.id);
    expect(e?.item.status.fetch).toBe("done");
    expect(e?.item.status.transcribe).toBe("skipped");
    expect(e?.item.status.enrich).toBe("done");
    expect(gemCalls).toBeGreaterThan(0);
  });
});

describe("translation language options", () => {
  it("keeps the order of known languages and appends saved extras", () => {
    expect(keepOptions(["uk", "xx"]).slice(0, 3)).toEqual(["uk", "en", "ru"]);
    expect(keepOptions(["xx"])).toContain("xx");
    expect(toggleKeep(["en", "uk"], "ru")).toEqual(["uk", "en", "ru"]);
    expect(toggleKeep(["uk", "en"], "uk")).toEqual(["en"]);
  });

  it("names languages in the UI language", () => {
    expect(languageName("de", "en")).toBe("German");
    expect(languageName("zz-invalid-code-", "en")).toBe("zz-invalid-code-");
  });
});

describe("topic suggestions end to end", () => {
  const setup = async () => {
    const vault = new Vault(new MemoryFs(), "/Inbox", { deviceKind: "pc" });
    const topic = await vault.createProject("Fitness");
    const other = await vault.createProject("Show");
    const item = (await vault.createItem({ text: "vague idea" })).item;
    await vault.setStep(item.id, "enrich", "done");
    const classifier = {
      calls: 0,
      classify: async function (this: { calls: number }) {
        this.calls++;
        return { choice: { [topic.id]: 0.5, [other.id]: 0.3, __new__: 0.1 }, model: "f" };
      },
    };
    const run = () => new StepQueue({ vault, runner: new ClassifyRunner(vault, classifier) }).run();
    await run();
    return { vault, topic, item, classifier, run };
  };

  it("dismiss clears candidates and later runs do not bring them back", async () => {
    const { vault, item, classifier, run } = await setup();
    expect((await vault.readItem(item.id))?.status.classify).toBe("needs_review");
    await dismissTopicSuggestions(vault, item.id);
    await run();
    await run();
    const saved = await vault.readItem(item.id);
    expect(classifier.calls).toBe(1);
    expect(saved?.status.classify).toBe("skipped");
    expect(saved?.json.candidates).toEqual([]);
  });

  it("accept writes a user topic and marks classify done", async () => {
    const { vault, topic, item, classifier, run } = await setup();
    await acceptTopicSuggestion(vault, item.id, topic.id);
    await run();
    const saved = await vault.readItem(item.id);
    expect(saved?.status.classify).toBe("done");
    expect(saved?.json.projects).toEqual([{ id: topic.id, primary: true, by: "user" }]);
    expect(saved?.json.candidates).toEqual([]);
    expect(classifier.calls).toBe(1);
  });
});
