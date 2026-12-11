import { type HttpRequest, response } from "@study/providers";
import { MemoryFs, Vault } from "@study/vault";
import { describe, expect, it } from "vitest";
import { inboxTelegramPull } from "./commands";
import { captureNote, pullTelegram, type TelegramCapture, TelegramInbox } from "./telegram";

/** Скрипт Apps Script у пам'яті: записи, файли, підтвердження. */
function fakeScript(captures: TelegramCapture[], key = "k") {
  const acked: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  const http = {
    request: async (r: HttpRequest) => {
      const b = JSON.parse(String(r.body)) as Record<string, unknown>;
      bodies.push(b);
      if (b.key !== key) return response(200, '{"ok":false,"error":"unauthorized"}');
      if (b.action === "list") return response(200, JSON.stringify({ ok: true, captures }));
      if (b.action === "file")
        return response(
          200,
          JSON.stringify({ ok: true, name: "x", mime: "image/jpeg", base64: btoa("jpeg!") }),
        );
      acked.push(...(b.ids as string[]));
      return response(200, '{"ok":true}');
    },
  };
  return { http, acked, bodies };
}

const caps: TelegramCapture[] = [
  {
    id: "111_1",
    date: "2026-12-11T10:00:00Z",
    text: "https://t.me/dou_ua/42\n\nПост каналу",
    origin: "DOU",
    media: [],
  },
  {
    id: "-100_g1",
    date: "2026-12-11T10:01:00Z",
    text: "альбом",
    topic: "Show",
    media: [
      { name: "photo_5.jpg", mime: "image/jpeg", driveId: "d1" },
      { name: "video_6.mp4", size: 30_000_000, tooBig: true },
    ],
  },
];

describe("telegram pull", () => {
  it("saves posts with files and topics, then acknowledges them", async () => {
    const fs = new MemoryFs();
    const vault = new Vault(fs, "/Inbox", { deviceKind: "pc" });
    await vault.createProject("show");
    const script = fakeScript(caps);
    const inbox = new TelegramInbox({ http: script.http, url: "https://script/exec", key: "k" });
    const r = await pullTelegram(inbox, vault, fs);
    expect(r).toEqual({ saved: 2, duplicates: 0, failed: [] });
    expect(script.acked).toEqual(["111_1", "-100_g1"]);
    const entries = await vault.listItems();
    const post = entries.find((e) => e.item.url === "https://t.me/dou_ua/42");
    expect(post?.item.platform).toBe("telegram");
    expect(post?.item.userNote).toBe("Telegram: DOU");
    const album = entries.find((e) => e.text === "альбом");
    expect(album?.item.media.map((m) => m.name)).toEqual(["photo_5.jpg"]);
    expect(album?.item.projectIds).toEqual([(await vault.listProjects())[0]?.id]);
    expect(album?.item.userNote).toContain("video_6.mp4: over 20 MB");
    expect(await vault.listProjects()).toHaveLength(1);
    expect(await fs.list("/Inbox/.cache/telegram")).toEqual([]);
  });

  it("creates a missing topic; empty posts are acknowledged too", async () => {
    const fs = new MemoryFs();
    const vault = new Vault(fs, "/Inbox", { deviceKind: "pc" });
    const script = fakeScript([
      { id: "a", date: "2026-12-11T10:00:00Z", text: "ідея", topic: "Games", media: [] },
      { id: "b", date: "2026-12-11T10:00:00Z", text: "", media: [] },
    ]);
    const inbox = new TelegramInbox({ http: script.http, url: "u", key: "k" });
    const r = await pullTelegram(inbox, vault, fs);
    expect(r.saved).toBe(1);
    expect((await vault.listProjects()).map((p) => p.name)).toEqual(["Games"]);
    expect(script.acked).toEqual(["a", "b"]);
  });

  it("a wrong key is an invalid-key error; the command says when it is not set up", async () => {
    const fs = new MemoryFs();
    const vault = new Vault(fs, "/Inbox", { deviceKind: "pc" });
    const inbox = new TelegramInbox({
      http: fakeScript(caps, "right").http,
      url: "u",
      key: "wrong",
    });
    await expect(pullTelegram(inbox, vault, fs)).rejects.toMatchObject({ kind: "invalid_key" });
    await expect(inboxTelegramPull.run({}, { vault, telegram: () => null })).rejects.toThrow(
      /LIFE_TG_URL/,
    );
  });

  it("notes the origin and files the bot could not fetch", () => {
    expect(captureNote(caps[0] as TelegramCapture)).toBe("Telegram: DOU");
    expect(captureNote({ ...(caps[1] as TelegramCapture), origin: undefined } as never)).toBe(
      "video_6.mp4: over 20 MB, not downloaded by the bot",
    );
  });
});
