import type { FocusSettings } from "@study/workspace-module";
import { describe, expect, it, vi } from "vitest";
import type { FocusConfig, FocusHost, FocusStatus } from "../platform/focus";
import { FocusSync, isOn, START_MS } from "./focusSync";

function setup(saved: FocusSettings = { mode: "off", apps: null }) {
  let settings = saved;
  let now = 1_000_000;
  const status: FocusStatus = {
    supported: true,
    usage: false,
    overlay: false,
    exact: true,
    running: false,
    active: null,
  };
  const sent: FocusConfig[] = [];
  const host: FocusHost = {
    status: async () => ({ ...status }),
    configure: async (c) => {
      sent.push(c);
    },
    apps: async () => [],
    openSettings: async () => true,
    stats: async () => ({ shows: [], closes: [] }),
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
    const h = setup({ mode: "plan", apps: null });
    await h.sync.start({ home: "Home" });
    expect(h.sent).toEqual([{ mode: "plan", apps: [], labels: { home: "Home" } }]);
    expect(isOn(h.sync.get().settings)).toBe(false);
    await h.sync.save({ apps: ["a.b"] });
    expect(h.sent.at(-1)).toEqual({ mode: "plan", apps: ["a.b"], labels: { home: "Home" } });
    expect(isOn(h.sync.get().settings)).toBe(true);
  });

  it("tells «not allowed», «ready», «starting», «stuck» and «running» apart", async () => {
    const h = setup({ mode: "plan", apps: ["a.b"] });
    const service = async () => {
      await h.sync.refresh();
      return h.sync.get().service;
    };
    expect(h.sync.get().service).toBe("unknown");
    await h.sync.start({});
    expect(await service()).toBe("denied");
    h.status.usage = true;
    expect(await service()).toBe("denied");
    h.status.overlay = true;
    expect(await service()).toBe("idle");
    h.status.active = { taskId: "a", title: "A", byTimer: false, until: 1 };
    expect(await service()).toBe("starting");
    h.tick(START_MS);
    expect(await service()).toBe("stuck");
    h.status.running = true;
    expect(await service()).toBe("running");
    h.status.active = null;
    expect(await service()).toBe("idle");
    h.status.supported = false;
    expect(await service()).toBe("unsupported");
  });

  it("«Remind» needs no window permission", async () => {
    const h = setup({ mode: "remind", apps: ["a.b"] });
    h.status.usage = true;
    await h.sync.start({});
    expect(h.sync.get().service).toBe("idle");
    await h.sync.save({ mode: "plan" });
    expect(h.sync.get().service).toBe("denied");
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
    await expect(h.sync.save({ mode: "plan" })).rejects.toThrow("read-only");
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
    h.status.usage = true;
    await h.sync.refresh();
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
