import { describe, expect, it, vi } from "vitest";
import { Autosaver, type SaveStatus } from "./autosave";

/** «Файл» з оптимістичним блокуванням і повільним записом. */
function harness(initial = "v0") {
  let updated = initial;
  let n = 0;
  const calls: Array<{ body: string; base: string | null | undefined }> = [];
  const statuses: SaveStatus[] = [];
  const saver = new Autosaver({
    base: initial,
    delayMs: 800,
    isConflict: (e) => e instanceof Error && e.message === "conflict",
    onStatus: (s) => statuses.push(s),
    save: async (body, base) => {
      calls.push({ body, base });
      await new Promise((r) => setTimeout(r, 50));
      if (base !== undefined && base !== updated) throw new Error("conflict");
      updated = `v${++n}`;
      return updated;
    },
  });
  return {
    saver,
    calls,
    statuses,
    external: () => {
      updated = "other";
    },
  };
}

describe("Autosaver", () => {
  it("timer + Ctrl+S + unmount at once → one write per distinct text, no false conflict", async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      h.saver.change("a");
      vi.advanceTimersByTime(800); // таймер запускає flush
      const s1 = h.saver.flush(); // Ctrl+S під час запису
      const s2 = h.saver.flush(); // розмонтування
      await vi.runAllTimersAsync();
      expect(await s1).toBe(true);
      expect(await s2).toBe(true);
      expect(h.calls).toEqual([{ body: "a", base: "v0" }]);
      expect(h.statuses.at(-1)).toBe("saved");
    } finally {
      vi.useRealTimers();
    }
  });

  it("typing during an in-flight save queues one more write with the new base", async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      h.saver.change("a");
      const first = h.saver.flush();
      await vi.advanceTimersByTimeAsync(10); // запис «a» ще йде
      h.saver.change("ab");
      const second = h.saver.flush();
      const third = h.saver.flush();
      await vi.runAllTimersAsync();
      expect([await first, await second, await third]).toEqual([true, true, true]);
      expect(h.calls).toEqual([
        { body: "a", base: "v0" },
        { body: "ab", base: "v1" },
      ]);
      expect(h.saver.dirty).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a real external change is a conflict; overwrite saves without the base", async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      h.external();
      h.saver.change("mine");
      const r = h.saver.flush();
      await vi.runAllTimersAsync();
      expect(await r).toBe(false);
      expect(h.saver.current).toBe("conflict");
      expect(h.saver.dirty).toBe(true);
      h.saver.change("mine 2"); // конфлікт лишається видимим
      expect(h.saver.current).toBe("conflict");
      const o = h.saver.overwrite();
      await vi.runAllTimersAsync();
      expect(await o).toBe(true);
      expect(h.calls.at(-1)).toEqual({ body: "mine 2", base: undefined });
      expect(h.saver.current).toBe("saved");
    } finally {
      vi.useRealTimers();
    }
  });

  it("flush with nothing pending does not write", async () => {
    const h = harness();
    expect(await h.saver.flush()).toBe(true);
    expect(h.calls).toEqual([]);
  });
});
