import { describe, expect, it } from "vitest";
import { type ChannelLike, createFakeNotify, createTauriNotify } from "./notify";

function fakeCore(status: unknown) {
  const calls: [string, unknown][] = [];
  let channel: ChannelLike | null = null;
  return {
    calls,
    fire: () => channel?.onmessage(null),
    core: {
      invoke: async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
        calls.push([cmd, args]);
        if (cmd.endsWith("|status")) return status as T;
        if (cmd.endsWith("|drain")) return { lines: ["{}"] } as T;
        return undefined as T;
      },
      newChannel: () => {
        channel = { id: 7, onmessage: () => {} };
        return channel;
      },
    },
  };
}

describe("tauri adapter", () => {
  it("is null where the plugin reports unsupported (desktop)", async () => {
    const f = fakeCore({ supported: false, permission: "unsupported", exactAlarms: false });
    expect(await createTauriNotify(f.core)).toBeNull();
  });

  it("is null when the plugin is missing", async () => {
    const host = await createTauriNotify({
      invoke: async () => {
        throw new Error("plugin not found");
      },
      newChannel: () => ({ id: 1, onmessage: () => {} }),
    });
    expect(host).toBeNull();
  });

  it("calls the plugin commands with the Kotlin argument shapes", async () => {
    const f = fakeCore({ supported: true, permission: "granted", exactAlarms: true });
    const host = await createTauriNotify(f.core);
    if (!host) throw new Error("host");
    await host.timer(null);
    await host.schedule(null, true);
    await host.quick(true);
    await host.openSettings("exactAlarms");
    await host.ack(["a"]);
    expect(await host.drain()).toEqual(["{}"]);
    let got = 0;
    const off = await host.listen(() => {
      got += 1;
    });
    f.fire();
    off();
    expect(got).toBe(1);
    expect(f.calls.map(([c]) => c)).toEqual([
      "plugin:lifeos-notify|status",
      "plugin:lifeos-notify|timer",
      "plugin:lifeos-notify|schedule",
      "plugin:lifeos-notify|quick",
      "plugin:lifeos-notify|open_settings",
      "plugin:lifeos-notify|ack",
      "plugin:lifeos-notify|drain",
      "plugin:lifeos-notify|register_listener",
      "plugin:lifeos-notify|remove_listener",
    ]);
    expect(f.calls[1]?.[1]).toEqual({ timer: null });
    expect(f.calls[2]?.[1]).toEqual({ day: null, visible: true });
    expect(f.calls[3]?.[1]).toEqual({ enabled: true });
    expect(f.calls[5]?.[1]).toEqual({ ids: ["a"] });
    expect(f.calls[7]?.[1]).toMatchObject({ event: "action" });
    expect(f.calls[8]?.[1]).toEqual({ event: "action", channelId: 7 });
  });
});

describe("fake", () => {
  it("records calls and keeps a queue until acknowledged", async () => {
    const fake = createFakeNotify();
    let signals = 0;
    await fake.listen(() => {
      signals += 1;
    });
    const id = fake.push("quick.note", { text: "x" }, 5);
    expect(signals).toBe(1);
    expect(await fake.drain()).toEqual([
      JSON.stringify({ id, kind: "quick.note", payload: { text: "x" }, at: 5 }),
    ]);
    await fake.ack([id]);
    expect(await fake.drain()).toEqual([]);
    expect((await fake.requestPermission()).permission).toBe("granted");
    expect(fake.calls.map((c) => c.method)).toEqual(["drain", "ack", "drain", "requestPermission"]);
  });
});
