import { describe, expect, it } from "vitest";
import {
  dictionaryInfo,
  importDictionary,
  lookupWord,
  openStore,
  removeDictionary,
  wordInfos,
} from "./index";
import { createNodeExecutor } from "./testing/nodeExecutor";

const PACK = [
  { v: 1, source: "test", built: "2026-12-01T00:00:00Z" },
  {
    w: "catch",
    p: "verb",
    g: ["To capture."],
    i: "/kætʃ/",
    t: ["ловити"],
    f: ["catches", "caught"],
    r: 1418,
  },
  { w: "catch", p: "noun", g: ["The act of seizing."], r: 1418 },
  { w: "caught", p: "adj", g: ["Out in cricket."], r: 1326 },
  { w: "see", p: "verb", g: ["To perceive."], t: ["бачити"], f: ["saw", "seen"], r: 150 },
  { w: "saw", p: "noun", g: ["A cutting tool."], t: ["пилка"], r: 1200 },
  { w: "give", p: "verb", g: ["To transfer."], r: 200 },
  { w: "give up", p: "verb", g: ["To surrender."], t: ["здаватися"] },
  { w: "the", p: "article", g: ["Definite article."], r: 1 },
  { w: "the", of: ["thee"] },
  { w: "thee", p: "pron", g: ["You."], r: 20000 },
  { w: "stop", p: "verb", g: ["To halt."], r: 300 },
  { w: "gave", of: ["give"] },
].map((l) => JSON.stringify(l));

async function* lines() {
  yield* PACK;
}

async function store() {
  const s = await openStore(createNodeExecutor(), { deviceKind: "test" });
  await importDictionary(s, lines());
  return s;
}

describe("dictionary", () => {
  it("imports a pack and reports it", async () => {
    const s = await store();
    expect(await dictionaryInfo(s)).toEqual({
      built: "2026-12-01T00:00:00Z",
      entries: 10,
      forms: 6,
    });
    await removeDictionary(s);
    expect(await dictionaryInfo(s)).toBeNull();
    expect(await lookupWord(s, "catch")).toEqual([]);
  });

  it("rejects an unknown pack format", async () => {
    const s = await openStore(createNodeExecutor(), { deviceKind: "test" });
    async function* bad() {
      yield '{"v":2}';
    }
    await expect(importDictionary(s, bad())).rejects.toThrow();
    expect(await dictionaryInfo(s)).toBeNull();
  });

  it("groups senses of a word", async () => {
    const [hit] = await lookupWord(await store(), "Catch");
    expect(hit?.word).toBe("catch");
    expect(hit?.ipa).toBe("/kætʃ/");
    expect(hit?.senses.map((x) => x.pos)).toEqual(["verb", "noun"]);
    expect(hit?.senses[0]?.translations).toEqual(["ловити"]);
  });

  it("puts the lemma of an inflected form first", async () => {
    const s = await store();
    expect((await lookupWord(s, "caught")).map((h) => [h.word, h.via])).toEqual([
      ["catch", "form"],
      ["caught", "exact"],
    ]);
    expect((await lookupWord(s, "saw")).map((h) => h.word)).toEqual(["see", "saw"]);
    expect((await lookupWord(s, "the")).map((h) => h.word)).toEqual(["the", "thee"]);
  });

  it("falls back to rules", async () => {
    const [hit] = await lookupWord(await store(), "stopped");
    expect(hit).toMatchObject({ word: "stop", via: "rule" });
  });

  it("finds phrasal verbs from the following words", async () => {
    const s = await store();
    expect((await lookupWord(s, "gave", ["up", "on"])).map((h) => h.word)).toEqual([
      "give up",
      "give",
    ]);
    expect((await lookupWord(s, "give", ["it"])).map((h) => h.word)).toEqual(["give"]);
  });

  it("returns nothing for unknown words", async () => {
    expect(await lookupWord(await store(), "qwerty")).toEqual([]);
  });

  it("finds lemmas and frequency for many words at once", async () => {
    const infos = await wordInfos(await store(), [
      "Caught",
      "saw",
      "the",
      "stopped",
      "gave",
      "Bob",
    ]);
    expect(Object.fromEntries(infos)).toEqual({
      caught: { lemma: "catch", rank: 1418 },
      saw: { lemma: "see", rank: 150 },
      the: { lemma: "the", rank: 1 },
      stopped: { lemma: "stop", rank: 300 },
      gave: { lemma: "give", rank: 200 },
    });
  });
});
