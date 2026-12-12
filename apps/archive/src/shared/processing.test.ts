import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFS,
  inPrivateTopic,
  isScriptUrl,
  LocalCounterStore,
  readPrefs,
  resetRetries,
  summarizeProcess,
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
    writePrefs({ autoProcess: false, model: "flashLite" }, s);
    expect(readPrefs(s)).toEqual({ autoProcess: false, model: "flashLite" });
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
    ).toEqual({ kind: "done", processed: 3 });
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
