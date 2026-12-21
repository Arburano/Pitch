import { describe, expect, it } from "vitest";
import {
  createPrefsStore,
  DEFAULT_NOTIFY_PREFS,
  NOTIFY_PREFS_KEY,
  parsePrefs,
} from "./notifyPrefs";

describe("notify prefs", () => {
  it("falls back to defaults field by field", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_NOTIFY_PREFS);
    expect(parsePrefs("{bad")).toEqual(DEFAULT_NOTIFY_PREFS);
    expect(parsePrefs(JSON.stringify({ quick: true, morning: "yes" }))).toEqual({
      ...DEFAULT_NOTIFY_PREFS,
      quick: true,
    });
  });

  it("keeps the old «today» switch for the task notification", () => {
    expect(parsePrefs(JSON.stringify({ today: false }))).toMatchObject({
      task: false,
      morning: true,
    });
    expect(parsePrefs(JSON.stringify({ today: true }))).toMatchObject({ task: true });
    expect(parsePrefs(JSON.stringify({ today: false, task: true }))).toMatchObject({ task: true });
  });

  it("saves and notifies subscribers", () => {
    const map = new Map<string, string>();
    const store = createPrefsStore({
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
    });
    let n = 0;
    const off = store.subscribe(() => {
      n += 1;
    });
    store.set({ hidePrivate: true });
    off();
    store.set({ task: false });
    expect(n).toBe(1);
    expect(parsePrefs(map.get(NOTIFY_PREFS_KEY) ?? null)).toMatchObject({
      hidePrivate: true,
      task: false,
    });
  });
});
