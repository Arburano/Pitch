import type { FocusSettings } from "@study/workspace-module";
import { describe, expect, it, vi } from "vitest";
import type { FocusConfig, FocusHost, FocusStatus } from "../platform/focus";
import { FocusSync, isBlocking, START_MS } from "./focusSync";

function setup(saved: FocusSettings = { mode: "off", apps: null }) {
  let settings = saved;
  let now = 1_000_000;
  const status: FocusStatus = { supported: true, enabled: false, running: false, active: null };
  const sent: FocusConfig[] = [];
  const host: FocusHost = {
    status: async () => ({ ...status }),
    configure: async (c) => {
      sent.push(c);
    },
    apps: async () => [],
    openSettings: async () => true,
    attempts: async () => [],
  };
  const run = vi.fn(async (id: string, input?: unknown) => {
    if (id === "ws.focus.set") settings = { ...settings, ...(input as object) };
    return settings;
  });
  const sync = new FocusSync({ host, run: run as never, now: () => now });
  return { sync, host, status, sent, run, tick: (ms: number) => (now += ms) };
}

describe("FocusSync", () => {
  it("sends the saved settings with labels at the start; an unconfirmed list is empty", async () => {
    const h = setup({ mode: "block", apps: null });
    await h.sync.start({ home: "Home" });
    expect(h.sent).toEqual([{ mode: "block", apps: [], labels: { home: "Home" } }]);
    expect(isBlocking(h.sync.get().settings)).toBe(false);
    await h.sync.save({ apps: ["a.b"] });
    expect(h.sent.at(-1)).toEqual({ mode: "block", apps: ["a.b"], labels: { home: "Home" } });
    expect(isBlocking(h.sync.get().settings)).toBe(true);
  });

  it("tells «not enabled», «starting», «stuck» and «running» apart", async () => {
    const h = setup();
    const service = async () => {
      await h.sync.refresh();
      return h.sync.get().service;
    };
    expect(h.sync.get().service).toBe("unknown");
    expect(await service()).toBe("disabled");
    h.status.enabled = true;
    expect(await service()).toBe("starting");
    h.tick(START_MS);
    expect(await service()).toBe("stuck");
    h.status.running = true;
    expect(await service()).toBe("running");
    h.status.running = false;
    expect(await service()).toBe("starting");
    h.status.supported = false;
    expect(await service()).toBe("unsupported");
  });

  it("does not configure the plugin when the settings could not be read", async () => {
    const h = setup();
    h.run.mockRejectedValueOnce(new Error("no database"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await h.sync.start({});
    warn.mockRestore();
    expect(h.sent).toEqual([]);
  });

  it("a failed save changes nothing", async () => {
    const h = setup();
    await h.sync.start({});
    h.run.mockRejectedValueOnce(new Error("read-only"));
    await expect(h.sync.save({ mode: "block" })).rejects.toThrow("read-only");
    expect(h.sync.get().settings.mode).toBe("off");
    expect(h.sent).toHaveLength(1);
  });

  it("polling without changes does not notify screens", async () => {
    const h = setup();
    await h.sync.refresh();
    const seen = vi.fn();
    h.sync.subscribe(seen);
    await h.sync.refresh();
    expect(seen).not.toHaveBeenCalled();
    h.status.enabled = true;
    await h.sync.refresh();
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
