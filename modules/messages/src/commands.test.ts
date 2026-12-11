import { Registry } from "@study/commands";
import { MemoryFs, Queue } from "@study/vault";
import { describe, expect, it } from "vitest";
import { type Message, type MessagesCtx, messagesCommands } from "./commands";

describe("messages", () => {
  it("queues a notification for the phone without a proposal", async () => {
    const fs = new MemoryFs();
    const pc: MessagesCtx = {
      queue: new Queue(fs, "/Inbox", { deviceId: "pc", deviceKind: "pc" }),
    };
    const registry = new Registry(messagesCommands);
    const r = await registry.invoke(
      "notify.send",
      { title: "Plan changed", body: "Tomorrow: legs", link: "sport/plan" },
      pc,
      { caller: "agent" },
    );
    expect(r).toMatchObject({
      status: "done",
      output: { title: "Plan changed", delivered: false, runOn: "phone" },
    });

    const phone = new Queue(fs, "/Inbox", { deviceId: "phone", deviceKind: "phone" });
    const task = await phone.claimNext(["notify"]);
    expect(task).toMatchObject({
      title: "Plan changed",
      body: "Tomorrow: legs",
      link: "sport/plan",
    });
    await phone.complete(task?.id ?? "");

    const list = (await registry.invoke("notify.list", {}, pc, { caller: "agent" })) as {
      output: Message[];
    };
    expect(list.output.map((m) => m.delivered)).toEqual([true]);
  });

  it("rejects links that are not app paths", async () => {
    const registry = new Registry(messagesCommands);
    const ctx: MessagesCtx = {
      queue: new Queue(new MemoryFs(), "/Inbox", { deviceId: "pc", deviceKind: "pc" }),
    };
    await expect(
      registry.invoke("notify.send", { title: "x", link: "https://evil.example" }, ctx, {
        caller: "agent",
      }),
    ).rejects.toThrow(/app path/);
  });
});
