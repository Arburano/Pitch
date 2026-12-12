import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withPlaced } from "./board";
import { nodeFs } from "./node";
import { ITEM_SCHEMA_VERSION, Vault } from "./vault";

describe("Vault", () => {
  let root: string;
  let vault: Vault;
  let now: Date;

  beforeEach(async () => {
    now = new Date("2026-12-06T10:00:00.000Z");
    root = await mkdtemp(join(tmpdir(), "vault_test"));
    vault = new Vault(nodeFs, root, { deviceKind: "phone", clock: () => now });
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  const later = (minutes: number) => {
    now = new Date(now.getTime() + minutes * 60_000);
  };

  it("saves a link with pending steps under items/YYYY/MM/<id>", async () => {
    const r = await vault.createItem({ text: "https://youtu.be/abc?utm_source=x" });
    expect(r.type).toBe("created");
    const item = r.item;
    expect(item.dirPath).toContain(`items/2026/12/${item.id}`);
    expect(item.kind).toBe("video");
    expect(item.platform).toBe("youtube");
    expect(item.canonicalUrl).toBe("https://youtu.be/abc");
    expect(Object.values(item.status).every((s) => s === "pending")).toBe(true);

    const json = JSON.parse(await readFile(join(item.dirPath, "item.json"), "utf8"));
    expect(json.schemaVersion).toBe(ITEM_SCHEMA_VERSION);
    expect(json.createdOn).toBe("phone");
    expect(json.createdAt).toBe("2026-12-06T10:00:00.000Z");
    expect(await readFile(join(item.dirPath, "raw.txt"), "utf8")).toBe(
      "https://youtu.be/abc?utm_source=x",
    );
    expect((await readdir(item.dirPath)).some((f) => f.endsWith(".tmp"))).toBe(false);
  });

  it("returns a duplicate for the same canonical URL", async () => {
    await vault.createItem({ text: "https://example.com/a" });
    const again = await vault.createItem({ text: "https://example.com/a?utm_medium=share#top" });
    expect(again.type).toBe("duplicate");
    expect(await vault.listItems()).toHaveLength(1);
  });

  it("skips fetch and transcribe for plain text", async () => {
    const r = await vault.createItem({ text: "just a thought" });
    expect(r.item.kind).toBe("text");
    expect(r.item.status.fetch).toBe("skipped");
    expect(r.item.status.transcribe).toBe("skipped");
    expect(r.item.status.enrich).toBe("pending");
  });

  it("copies files into media/ with sha256, size and mime", async () => {
    const src = join(root, "notes.md");
    await writeFile(src, "# Plan\n\nRound one: blind auction.");
    const pdf = join(root, "doc.pdf");
    await writeFile(pdf, Buffer.from([37, 80, 68, 70]));
    const r = await vault.createItem({
      files: [
        { path: src, name: "notes.md" },
        { path: pdf, name: "doc.pdf" },
      ],
    });
    const media = r.item.media;
    expect(r.item.kind).toBe("file");
    expect(media.map((m) => m.file)).toEqual(["media/notes.md", "media/doc.pdf"]);
    expect(media[0]?.mime).toBe("text/markdown");
    expect(media[1]?.mime).toBe("application/pdf");
    expect(media[1]?.bytes).toBe(4);
    expect(media[0]?.sha256).toHaveLength(64);

    const [entry] = await vault.listItems();
    expect(entry?.text).toContain("blind auction");
    expect(entry?.title).toBe("notes.md");
  });

  it("lists newest first and hides deleted items", async () => {
    const a = await vault.createItem({ text: "first" });
    later(60);
    const b = await vault.createItem({ text: "second" });
    expect((await vault.listItems()).map((e) => e.item.id)).toEqual([b.item.id, a.item.id]);

    await vault.deleteItem(a.item.id);
    expect((await vault.listItems()).map((e) => e.item.id)).toEqual([b.item.id]);
    expect(await nodeFs.exists(join(root, "trash", a.item.id))).toBe(true);
  });

  it("restores and purges from the trash", async () => {
    const a = await vault.createItem({ text: "keep me" });
    const b = await vault.createItem({ text: "drop me" });
    await vault.deleteItem(a.item.id);
    later(1);
    await vault.deleteItem(b.item.id);
    expect((await vault.listTrash()).map((e) => e.item.id)).toEqual([b.item.id, a.item.id]);

    await vault.restoreItem(a.item.id);
    const restored = await vault.readItem(a.item.id);
    expect(restored?.deleted).toBe(false);
    expect(restored?.dirPath).toContain("items/2026/12/");

    later(31 * 24 * 60);
    expect(await vault.purgeExpiredTrash()).toBe(1);
    expect(await vault.listTrash()).toHaveLength(0);
  });

  it("stamps pin and topic changes", async () => {
    const r = await vault.createItem({ text: "idea", note: "for the show" });
    later(5);
    await vault.setPinned(r.item.id, true);
    const item = await vault.setProjects(r.item.id, ["container-show"]);
    expect(item.pinned).toBe(true);
    expect(item.projectIds).toEqual(["container-show"]);
    expect(item.userNote).toBe("for the show");
    const fields = item.json.fields as Record<string, string>;
    expect(fields.pinned).toBe("2026-12-06T10:05:00.000Z");
    expect(fields.projects).toBe("2026-12-06T10:05:00.000Z");
  });

  it("keeps unknown fields on update", async () => {
    const r = await vault.createItem({ text: "x" });
    const file = join(r.item.dirPath, "item.json");
    const json = JSON.parse(await readFile(file, "utf8"));
    json.ai = { title: "From the future" };
    json.futureField = 42;
    await writeFile(file, JSON.stringify(json));
    const updated = await vault.setPinned(r.item.id, true);
    expect(updated.aiTitle).toBe("From the future");
    expect(updated.json.futureField).toBe(42);
  });

  it("saves fetched files without duplicating roles and reopens enrich", async () => {
    const r = await vault.createItem({ text: "https://youtu.be/abc" });
    await vault.setStep(r.item.id, "enrich", "done");
    const staged = join(root, "staged.mp4");
    await writeFile(staged, "video bytes");
    const thumb = join(root, "thumb.jpg");
    await writeFile(thumb, "jpg");
    const item = await vault.saveFetched(r.item.id, {
      files: [
        { path: staged, name: "video.mp4", role: "video", durationSec: 12 },
        { path: thumb, name: "thumb.jpg", role: "thumbnail" },
      ],
      content: "# Title\n\nDescription",
      source: { title: "Title", author: null },
    });
    expect(item.status.fetch).toBe("done");
    expect(item.status.enrich).toBe("pending");
    expect(item.sourceTitle).toBe("Title");
    expect(item.media.map((m) => [m.name, m.role, m.mime])).toEqual([
      ["video.mp4", "video", "video/mp4"],
      ["thumb.jpg", "thumbnail", "image/jpeg"],
    ]);

    const again = join(root, "again.mp4");
    await writeFile(again, "other video");
    const second = await vault.saveFetched(r.item.id, {
      files: [{ path: again, name: "video.mp4", role: "video" }],
    });
    expect(second.media).toHaveLength(2);
    expect(await nodeFs.exists(again)).toBe(false);

    const entry = await vault.readEntry(r.item.id);
    expect(entry?.fetched).toContain("Description");
    expect(entry?.title).toBe("Title");
  });

  it("keeps only real speech from transcripts", async () => {
    const r = await vault.createItem({ text: "https://youtu.be/abc" });
    await vault.saveTranscript(
      r.item.id,
      "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n[Music]\n",
      "en",
    );
    expect((await vault.readEntry(r.item.id))?.transcript).toBe("");
    await vault.saveTranscript(
      r.item.id,
      "WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nToday we build a small solar charger\n",
    );
    const entry = await vault.readEntry(r.item.id);
    expect(entry?.transcript).toBe("Today we build a small solar charger");
    expect(entry?.item.json.source).toMatchObject({ language: "en" });
  });

  it("creates topics with unique transliterated slugs", async () => {
    const a = await vault.createProject("Шоу «Контейнери»", { description: "d" });
    const b = await vault.createProject("Шоу Контейнери");
    expect(a.id).toBe("shou-konteinery");
    expect(b.id).toBe("shou-konteinery-2");
    expect((await vault.listProjects()).map((p) => p.name)).toEqual([
      "Шоу «Контейнери»",
      "Шоу Контейнери",
    ]);
    const priv = await vault.setProjectLocalOnly(a.id, true);
    expect(priv.localOnly).toBe(true);
  });

  it("adds, updates and deletes sources", async () => {
    const s = await vault.addSource({ type: "subreddit", handle: "LocalLLaMA" });
    expect(s.id).toBe("subreddit-localllama");
    expect(s.name).toBe("r/LocalLLaMA");
    await vault.updateSource(s.id, { watch: "off" });
    expect((await vault.listSources())[0]?.enabled).toBe(false);
    await vault.deleteSource(s.id);
    expect(await vault.listSources()).toHaveLength(0);
  });

  it("round-trips a moodboard and survives a broken file", async () => {
    const board = withPlaced(await vault.readBoard("ideas"), ["a/1.jpg", "b/2.jpg"]);
    await vault.writeBoard(board);
    expect((await vault.readBoard("ideas")).tiles["b/2.jpg"]).toEqual({ x: 204, y: 0, w: 180 });
    await writeFile(join(root, "boards", "ideas.json"), "{broken");
    expect(await vault.readBoard("ideas")).toEqual({ topicId: "ideas", groups: [], tiles: {} });
  });

  it("writes only known AI layers", async () => {
    const r = await vault.createItem({ text: "claim" });
    await vault.writeItemLayer(r.item.id, "factcheck.json", { verdict: "ok" });
    expect(await vault.readItemLayer(r.item.id, "factcheck.json")).toEqual({ verdict: "ok" });
    await vault.writeItemLayer(r.item.id, "translation.json", { to: "uk" });
    expect(await vault.readItemLayer(r.item.id, "translation.json")).toEqual({ to: "uk" });
    await expect(vault.writeItemLayer(r.item.id, "x.json", {})).rejects.toThrow(/Unknown layer/);
  });

  it("keeps the trash scenario from the fixture: order, restore, 30-day boundary", async () => {
    const a = await vault.createItem({ text: "a" });
    const b = await vault.createItem({ text: "b" });
    await vault.deleteItem(a.item.id);
    later(10 * 24 * 60);
    await vault.deleteItem(b.item.id);
    expect((await vault.listTrash()).map((e) => e.item.id)).toEqual([b.item.id, a.item.id]);
    await vault.restoreItem(b.item.id);
    expect((await vault.listItems()).map((e) => e.item.id)).toEqual([b.item.id]);

    // a was deleted exactly 30 days ago: equal to the cutoff is kept.
    later(20 * 24 * 60);
    expect(await vault.purgeExpiredTrash()).toBe(0);
    later(5 * 24 * 60);
    expect(await vault.purgeExpiredTrash()).toBe(1);
    expect(await vault.listTrash()).toEqual([]);
  });

  it("restores into items/YYYY/MM from createdAt, empties the trash, rejects unknown ids", async () => {
    now = new Date("2026-11-30T23:30:00.000Z");
    const a = await vault.createItem({ text: "late" });
    later(24 * 60);
    await vault.deleteItem(a.item.id);
    await vault.restoreItem(a.item.id);
    expect((await vault.readItem(a.item.id))?.dirPath).toContain(`items/2026/11/${a.item.id}`);
    await expect(vault.restoreItem("nope")).rejects.toThrow("Item nope is not in the trash");

    const b = await vault.createItem({ text: "b" });
    await vault.deleteItem(a.item.id);
    await vault.deleteItem(b.item.id);
    expect(await vault.emptyTrash()).toBe(2);
    expect(await vault.listTrash()).toEqual([]);
  });

  it("rejects empty input", async () => {
    await expect(vault.createItem({ text: "  " })).rejects.toThrow(/Nothing to save/);
  });
});
