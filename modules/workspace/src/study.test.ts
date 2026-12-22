import { Registry } from "@study/commands";
import { createRepository, openStore, pendingCount, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import { syncOnce } from "@study/sync";
import { createDemoConnector, DEMO_SYNC_KEY } from "@study/sync/demo";
import { describe, expect, it } from "vitest";
import { type StudyToday, WORKSPACE_SYNC_TABLES, workspaceCommands } from "./index";

const at = (iso: string) => Date.parse(`${iso}:00+02:00`);

async function both(nowIso = "2026-12-22T20:00") {
  const now = at(nowIso);
  const connector = createDemoConnector({ delayMs: 0 });
  const open = () => openStore(createNodeExecutor(), { deviceKind: "pc", now: () => now });
  const study = await open();
  const ws = await open();
  const registry = new Registry(workspaceCommands);
  return {
    study: {
      activity: createRepository(study, schema.activityLog),
      media: createRepository(study, schema.media),
      episodes: createRepository(study, schema.mediaEpisode),
      progress: createRepository(study, schema.mediaProgress),
      words: createRepository(study, schema.vocabWord),
    },
    ws,
    pass: async () => {
      // Study синхронізує все, Workspace — лише свій список.
      await syncOnce(study, connector("demo"), { apiKey: DEMO_SYNC_KEY });
      await syncOnce(ws, connector("demo"), {
        apiKey: DEMO_SYNC_KEY,
        tables: WORKSPACE_SYNC_TABLES,
      });
    },
    today: async (caller: "user" | "agent" = "user") => {
      const ctx = { store: ws, now: () => new Date(now), timeZone: "Europe/Kyiv" };
      const r = await registry.invoke("ws.study.today", {}, ctx, { caller });
      if (r.status !== "done") throw new Error("not done");
      return r.output as StudyToday | null;
    },
  };
}

describe("Study → sync → Today", () => {
  it("is null until Study data arrives", async () => {
    const h = await both();
    expect(await h.today()).toBeNull();
  });

  it("sums today's minutes in the local day and counts the streak", async () => {
    const h = await both();
    const log = (iso: string, minutes: number) =>
      h.study.activity.insert({ kind: "watch", minutes, at: at(iso) });
    await log("2026-12-22T00:10", 12.25);
    await log("2026-12-22T19:00", 10);
    await log("2026-12-21T23:50", 5);
    await log("2026-12-20T12:00", 5);
    await log("2026-12-18T12:00", 30);
    await h.pass();
    expect(await h.today()).toEqual({ minutes: 22.3, streak: 3, next: null });
    expect(await pendingCount(h.ws)).toBe(0);
  });

  it("a day without study yet does not break the streak", async () => {
    const h = await both("2026-12-22T08:00");
    await h.study.activity.insert({ kind: "training", minutes: 3, at: at("2026-12-21T12:00") });
    await h.pass();
    expect(await h.today()).toMatchObject({ minutes: 0, streak: 1 });
  });

  it("offers the last unfinished video, but not its title to the agent", async () => {
    const h = await both();
    const watch = async (title: string, iso: string, finished: boolean) => {
      const m = await h.study.media.insert({ kind: "youtube", title, youtubeId: title });
      const e = await h.study.episodes.insert({ mediaId: m.id, title, durationMs: 600_000 });
      await h.study.progress.insert({
        episodeId: e.id,
        positionMs: 60_000,
        finished,
        lastWatchedAt: at(iso),
      });
    };
    await watch("Старе", "2026-12-01T12:00", false);
    await h.pass();
    expect((await h.today())?.next).toBeNull();
    await watch("Недодивлене", "2026-12-20T12:00", false);
    await watch("Завершене", "2026-12-21T12:00", true);
    await h.pass();
    expect((await h.today())?.next).toEqual({
      title: "Недодивлене",
      positionMs: 60_000,
      durationMs: 600_000,
    });
    expect((await h.today("agent"))?.next).toBeNull();
  });

  it("does not take the vocabulary", async () => {
    const h = await both();
    await h.study.words.insert({ lemma: "look" });
    await h.pass();
    expect(await createRepository(h.ws, schema.vocabWord).list()).toEqual([]);
  });
});
