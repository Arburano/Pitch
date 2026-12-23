import { describe, expect, it } from "vitest";
import { createTauriNotify } from "./notify";

describe("createTauriNotify", () => {
  it("is null when the plugin is missing or unsupported (desktop)", async () => {
    const missing = await createTauriNotify({
      invoke: async () => {
        throw new Error("plugin not found");
      },
    });
    expect(missing).toBeNull();
    const desktop = await createTauriNotify({
      invoke: async <T>() =>
        ({ supported: false, permission: "unsupported", exactAlarms: false }) as T,
    });
    expect(desktop).toBeNull();
  });

  it("calls the plugin commands on Android", async () => {
    const calls: [string, unknown][] = [];
    const host = await createTauriNotify({
      invoke: async <T>(cmd: string, args?: unknown) => {
        calls.push([cmd, args]);
        return { supported: true, permission: "granted", exactAlarms: true } as T;
      },
    });
    expect(host).not.toBeNull();
    await host?.reminders([{ id: "sub:a:1", taskId: "sub:a", at: 1, title: "A", text: "" }]);
    await host?.configure({ hidePrivate: false, labels: { done: "OK" } });
    expect(calls.map(([c]) => c)).toEqual([
      "plugin:lifeos-notify|status",
      "plugin:lifeos-notify|reminders",
      "plugin:lifeos-notify|configure",
    ]);
    expect(calls[1]?.[1]).toEqual({
      items: [{ id: "sub:a:1", taskId: "sub:a", at: 1, title: "A", text: "" }],
    });
  });
});
