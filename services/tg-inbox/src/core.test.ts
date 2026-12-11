import { describe, expect, it } from "vitest";
import {
  type BotState,
  captureText,
  expandLinks,
  MAX_BOT_FILE,
  mergeCapture,
  parseAllowed,
  parseApiRequest,
  planPoll,
  type TgMessage,
  type TgUpdate,
} from "./core";

const ME = 111;
const GROUP = -100500;
const empty: BotState = { topics: {}, told: [] };
const allowed = new Set([ME, GROUP]);
const chat = { id: ME, type: "private" as const };
const msg = (id: number, extra: Partial<TgMessage> = {}): TgMessage => ({
  message_id: id,
  date: 1_765_450_000,
  chat,
  from: { id: ME },
  ...extra,
});
const upd = (update_id: number, message: TgMessage): TgUpdate => ({ update_id, message });

describe("telegram inbox", () => {
  it("expands hidden links and puts a channel post link first", () => {
    expect(
      expandLinks("Read this article now", [
        { type: "text_link", offset: 5, length: 12, url: "https://dou.ua/a" },
        { type: "bold", offset: 0, length: 4 },
      ]),
    ).toBe("Read this article (https://dou.ua/a) now");
    expect(
      captureText(
        msg(1, {
          caption: "Пост каналу",
          forward_origin: {
            type: "channel",
            chat: { id: -1, type: "channel", title: "DOU", username: "dou_ua" },
            message_id: 42,
          },
        }),
      ),
    ).toBe("https://t.me/dou_ua/42\n\nПост каналу");
  });

  it("saves allowed messages, takes the largest photo and flags files over 20 MB", () => {
    const plan = planPoll(
      [
        upd(10, msg(1, { text: "https://example.com/a" })),
        upd(11, {
          ...msg(2, {
            caption: "фото",
            photo: [
              { file_id: "s", file_unique_id: "us", file_size: 100, width: 90 },
              { file_id: "l", file_unique_id: "ul", file_size: 900, width: 1280 },
            ],
          }),
        }),
        upd(
          12,
          msg(3, { video: { file_id: "v", file_unique_id: "uv", file_size: MAX_BOT_FILE + 1 } }),
        ),
      ],
      empty,
      allowed,
    );
    expect(plan.offset).toBe(13);
    expect(plan.captures.map((c) => [c.id, c.text, c.messageIds])).toEqual([
      ["111_1", "https://example.com/a", [1]],
      ["111_2", "фото", [2]],
      ["111_3", "", [3]],
    ]);
    expect(plan.captures[1]?.media).toEqual([
      { fileId: "l", fileUniqueId: "ul", name: "photo_2.jpg", mime: "image/jpeg", size: 900 },
    ]);
    expect(plan.captures[2]?.media[0]?.tooBig).toBe(true);
    expect(plan.captures[0]?.date).toBe("2025-12-11T10:46:40.000Z");
  });

  it("merges an album into one capture", () => {
    const photo = (u: string) => [{ file_id: u, file_unique_id: u }];
    const plan = planPoll(
      [
        upd(1, msg(5, { media_group_id: "g1", photo: photo("a") })),
        upd(2, msg(6, { media_group_id: "g1", photo: photo("b"), caption: "альбом" })),
      ],
      empty,
      allowed,
    );
    expect(plan.captures).toHaveLength(1);
    expect(plan.captures[0]).toMatchObject({ id: "111_gg1", text: "альбом", messageIds: [5, 6] });
    expect(plan.captures[0]?.media.map((m) => m.fileId)).toEqual(["a", "b"]);
    // Решта альбому в наступному опитуванні дописується без дублів.
    const later = planPoll(
      [upd(3, msg(7, { media_group_id: "g1", photo: photo("c") }))],
      empty,
      allowed,
    );
    const first = plan.captures[0];
    const next = later.captures[0];
    if (!first || !next) throw new Error("no captures");
    const merged = mergeCapture(first, { ...next, media: [...next.media, ...first.media] });
    expect(merged.media.map((m) => m.fileId)).toEqual(["a", "b", "c"]);
    expect(merged.messageIds).toEqual([5, 6, 7]);
  });

  it("forum topics become archive topics; service messages are kept", () => {
    const g = { id: GROUP, type: "supergroup" as const, title: "Inbox" };
    const plan = planPoll(
      [
        upd(
          1,
          msg(100, { chat: g, message_thread_id: 100, forum_topic_created: { name: "Show" } }),
        ),
        upd(2, msg(101, { chat: g, message_thread_id: 100, is_topic_message: true, text: "ідея" })),
        upd(3, {
          ...msg(102, {
            chat: g,
            message_thread_id: 200,
            is_topic_message: true,
            text: "https://x.com/a/status/1",
            reply_to_message: msg(200, { chat: g, forum_topic_created: { name: "Games" } }),
          }),
        }),
        upd(4, msg(103, { chat: g, text: "загальна тема" })),
      ],
      empty,
      allowed,
    );
    expect(plan.captures.map((c) => [c.text, c.topic])).toEqual([
      ["ідея", "Show"],
      ["https://x.com/a/status/1", "Games"],
      ["загальна тема", undefined],
    ]);
    expect(plan.state.topics).toEqual({ "-100500:100": "Show", "-100500:200": "Games" });
  });

  it("strangers get their chat id once; /start gets a hint; bots are ignored", () => {
    const stranger = { id: 999, type: "private" as const };
    const first = planPoll(
      [
        upd(1, msg(1, { chat: stranger, from: { id: 999 }, text: "hi" })),
        upd(2, msg(2, { chat: stranger, from: { id: 999 }, text: "hi again" })),
        upd(3, msg(3, { text: "/start" })),
        upd(4, msg(4, { from: { id: 5, is_bot: true }, text: "bot" })),
      ],
      empty,
      allowed,
    );
    expect(first.strangers).toEqual([999]);
    expect(first.greet).toEqual([ME]);
    expect(first.captures).toEqual([]);
    const again = planPoll([upd(5, msg(5, { chat: stranger, text: "?" }))], first.state, allowed);
    expect(again.strangers).toEqual([]);
  });

  it("parses settings and device requests", () => {
    expect([...parseAllowed("111, -100500;  x")]).toEqual([111, -100500]);
    expect(parseApiRequest({ key: "k1", action: "list" }, "k1")).toEqual({ action: "list" });
    expect(parseApiRequest({ key: "k2", action: "list" }, "k1")).toEqual({ error: "unauthorized" });
    expect(parseApiRequest({ key: "k1", action: "ack", ids: ["a"] }, "k1")).toEqual({
      action: "ack",
      ids: ["a"],
    });
    expect(parseApiRequest({ key: "k1", action: "file" }, "k1")).toEqual({ error: "bad_request" });
  });
});
