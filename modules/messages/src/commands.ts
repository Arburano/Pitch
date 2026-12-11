import { type AnyCommand, defineCommand } from "@study/commands";
import type { Queue, QueueTask } from "@study/vault";
import { z } from "zod";

/**
 * Повідомлення агента (docs/port/CONVENTIONS.md, «Повідомлення від агента»): хаба немає,
 * сповіщення — задача `notify` у `Inbox/queue/`, яку Syncthing доставляє на телефон.
 */
export interface MessagesCtx {
  queue: Queue;
}

export interface Message {
  id: string;
  title: string;
  body: string;
  link: string | null;
  sentAt: string;
  delivered: boolean;
  runOn: string;
}

export const toMessage = (t: QueueTask): Message => ({
  id: t.id,
  title: t.title ?? "",
  body: t.body ?? "",
  link: t.link ?? null,
  sentAt: t.createdAt,
  delivered: t.state === "done",
  runOn: t.runOn,
});

export const notifySend = defineCommand({
  id: "notify.send",
  summary: "Send a notification to the phone (or the PC) through the synced queue",
  input: z.object({
    title: z.string().min(1).max(120),
    body: z.string().max(2000).default(""),
    link: z
      .string()
      .regex(/^[a-z][a-z0-9-]*(\/[\w.-]+)*$/, "app path like fitness/plan or inbox/item/<id>")
      .optional()
      .describe("screen to open on tap, e.g. sport/plan or inbox/item/<id>"),
    to: z.enum(["phone", "pc", "any"]).default("phone"),
  }),
  // Не змінює дані користувача — лише ставить сповіщення, тож агент шле його без підтвердження.
  mutates: false,
  run: async (input, ctx: MessagesCtx) =>
    toMessage(
      await ctx.queue.enqueue({
        type: "notify",
        runOn: input.to,
        title: input.title,
        ...(input.body ? { body: input.body } : {}),
        ...(input.link ? { link: input.link } : {}),
      }),
    ),
});

export const notifyList = defineCommand({
  id: "notify.list",
  summary: "List notifications the agent has sent, newest first",
  input: z.object({ limit: z.number().int().positive().default(20) }),
  mutates: false,
  run: async (input, ctx: MessagesCtx) =>
    (await ctx.queue.list({ type: "notify" })).reverse().slice(0, input.limit).map(toMessage),
});

export const messagesCommands: AnyCommand<MessagesCtx>[] = [notifySend, notifyList];
