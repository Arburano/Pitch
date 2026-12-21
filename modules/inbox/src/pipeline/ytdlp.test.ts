import {
  DownloadFailed,
  type HttpClient,
  NetworkError,
  PageFetcher,
  QuotaExceeded,
  response,
  type Transcriber,
} from "@study/providers";
import { MemoryFs, Vault } from "@study/vault";
import { beforeEach, describe, expect, it } from "vitest";
import { FetchRunner, type VideoMode } from "./fetch";
import { STEP_CANCELLED, StepQueue, type StepRunner } from "./stepQueue";
import { TranscribeRunner } from "./transcribe";
import {
  audioArgs,
  bestSubtitles,
  classifyYtDlpError,
  collectFetch,
  DOWNLOAD_TIMEOUT,
  fetchArgs,
  infoToMarkdown,
  trimInfo,
  usesYtDlp,
  VIDEO_TOO_LARGE,
  YtDlpDownloader,
  YtDlpError,
  type YtDlpHost,
  type YtDlpJob,
} from "./ytdlp";

const INFO = {
  title: "Blind auction",
  description: "How a blind auction works.",
  uploader: "Show maker",
  duration: 61,
  upload_date: "20261201",
  language: "uk",
  formats: ["huge"],
};
const VTT = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nПривіт усім, сьогодні про аукціон наосліп\n";

/** yt-dlp stand-in: writes what yt-dlp would into the folder. */
class FakeHost implements YtDlpHost {
  readonly available = true;
  readonly jobs: YtDlpJob[] = [];
  metered = false;
  constructor(
    private readonly fs: MemoryFs,
    private readonly files: Record<string, string> = {
      "media.info.json": JSON.stringify(INFO),
      "media.mp4": "video",
      "thumb.jpg": "jpg",
      "subs.uk.vtt": VTT,
      "audio.mp3": "mp3",
    },
    private readonly fail?: YtDlpError,
    private readonly out = "",
  ) {}
  async isMetered() {
    return this.metered;
  }
  async run(job: YtDlpJob) {
    this.jobs.push(job);
    const audio = job.args.includes("-x");
    for (const [name, text] of Object.entries(this.files)) {
      if (audio !== name.startsWith("audio")) continue;
      if (name.startsWith("media.m") && job.args.includes("--skip-download")) continue;
      await this.fs.writeText(`${job.dir}/${name}`, text);
    }
    job.onProgress?.(100);
    if (this.fail) throw this.fail;
    return { out: this.out };
  }
}

describe("yt-dlp arguments", () => {
  it("cap quality and skip the video when asked", () => {
    const withVideo = fetchArgs({ withVideo: true });
    expect(withVideo).toEqual(
      expect.arrayContaining(["--write-info-json", "--no-playlist", "--ignore-errors"]),
    );
    expect(withVideo.join(" ")).toContain("res:720");
    expect(withVideo.join(" ")).toContain("--max-filesize 500M");
    expect(withVideo).not.toContain("--skip-download");
    expect(fetchArgs({ withVideo: true, maxHeight: 480 }).join(" ")).toContain("res:480");
    const noVideo = fetchArgs({ withVideo: false });
    expect(noVideo).toContain("--skip-download");
    expect(noVideo).toContain("--write-subs");
    expect(noVideo).not.toContain("--max-filesize");
  });

  it("never carry a path or a URL", () => {
    for (const a of [...fetchArgs({ withVideo: true }), ...audioArgs()]) {
      expect(a).not.toMatch(/^\/|\.\.|:\/\//);
    }
  });

  it("leave Instagram to the page reader", () => {
    expect(usesYtDlp(new URL("https://www.instagram.com/reel/A/"))).toBe(false);
    expect(usesYtDlp(new URL("https://youtu.be/abc"))).toBe(true);
    expect(usesYtDlp(new URL("https://www.youtube.com/post/Ugkx1"))).toBe(false);
    expect(usesYtDlp(new URL("https://example.com/a"))).toBe(false);
  });
});

describe("yt-dlp output", () => {
  it("collect trims info and finds files", async () => {
    const fs = new MemoryFs();
    await fs.mkdir("/s");
    await new FakeHost(fs).run({ source: { url: "u" }, dir: "/s", args: [] });
    const v = await collectFetch(fs, "/s");
    expect(v.info).not.toHaveProperty("formats");
    expect(v.source).toEqual({
      title: "Blind auction",
      author: "Show maker",
      publishedAt: "2026-12-01T00:00:00.000Z",
      durationSec: 61,
      language: "uk",
    });
    expect(v.files.map((f) => [f.path, f.name, f.role])).toEqual([
      ["/s/media.mp4", "video.mp4", "video"],
      ["/s/thumb.jpg", "thumb.jpg", "thumbnail"],
      ["/s/subs.uk.vtt", "subs.uk.vtt", "subtitles"],
    ]);
    expect(v.content).toBe("# Blind auction\n\nShow maker\n\nHow a blind auction works.");
  });

  it("ignores unmerged tracks and partial files", async () => {
    const fs = new MemoryFs();
    for (const n of ["media.f137.mp4", "media.mp4.part", "media.mp4.ytdl"])
      await fs.seed(`/s/${n}`, "x");
    await expect(collectFetch(fs, "/s")).rejects.toThrow("yt-dlp wrote no metadata");
    await fs.seed("/s/media.info.json", JSON.stringify(INFO));
    const v = await collectFetch(fs, "/s");
    expect(v.hasVideo).toBe(false);
    expect(v.files).toEqual([]);
  });

  it("keeps the sound of audio-only links", async () => {
    const fs = new MemoryFs();
    await fs.seed("/s/media.info.json", JSON.stringify({ title: "Podcast", duration: 5 }));
    await fs.seed("/s/media.mp3", "x");
    const v = await collectFetch(fs, "/s");
    expect(v.kind).toBe("audio");
    expect(v.files[0]).toMatchObject({ name: "audio.mp3", role: "audio", durationSec: 5 });
  });

  it("lists chapters and drops null fields", () => {
    expect(
      infoToMarkdown({ title: "T", chapters: [{ start_time: 65.4, title: "Rules" }, null] }),
    ).toBe("# T\n\n\n## Chapters\n- 1:05 Rules");
    expect(trimInfo({ id: "a", title: null, url: "https://cdn/signed" })).toEqual({ id: "a" });
  });

  it("bestSubtitles prefers the language, then -orig", () => {
    const subs = ["subs.en.vtt", "subs.uk.vtt", "subs.uk-orig.vtt"];
    expect(bestSubtitles(subs, "uk")).toBe("subs.uk-orig.vtt");
    expect(bestSubtitles(subs, "de")).toBe("subs.uk-orig.vtt");
    expect(bestSubtitles(subs, "en")).toBe("subs.en.vtt");
    expect(bestSubtitles([], "uk")).toBeUndefined();
  });

  it("maps errors to types", () => {
    const noVideo = classifyYtDlpError("ERROR: [twitter] 1: No video could be found in this tweet");
    expect(noVideo).toBeInstanceOf(DownloadFailed);
    expect((noVideo as DownloadFailed).noVideo).toBe(true);
    expect(
      classifyYtDlpError("ERROR: Unable to download webpage: <urlopen error [Errno 7]>"),
    ).toBeInstanceOf(NetworkError);
    const now = new Date("2026-12-21T10:00:00Z");
    const quota = classifyYtDlpError("ERROR: HTTP Error 429: Too Many Requests", now);
    expect(quota).toBeInstanceOf(QuotaExceeded);
    expect((quota as QuotaExceeded).retryAt.toISOString()).toBe("2026-12-21T10:30:00.000Z");
    const other = classifyYtDlpError("WARNING: x\nERROR: Private video\n");
    expect(other).toBeInstanceOf(DownloadFailed);
    expect(other.message).toBe("Private video");
  });
});

describe("fetch and transcribe through yt-dlp", () => {
  let fs: MemoryFs;
  let vault: Vault;
  const http: HttpClient = {
    request: async ({ url }) =>
      response(
        200,
        `<html><head><title>Page</title></head><body><article><p>${"Readable text of the page. ".repeat(20)}</p></article></body></html>`,
        { "content-type": "text/html" },
        url,
      ),
  };

  beforeEach(() => {
    fs = new MemoryFs();
    vault = new Vault(fs, "/Inbox", { deviceKind: "pc" });
  });

  const queue = (runner: StepRunner) => new StepQueue({ vault, runner });
  const fetchQueue = (
    host: YtDlpHost,
    o: { videoMode?: VideoMode; forced?: Set<string>; onProgress?: (p: number) => void } = {},
  ) =>
    queue(
      new FetchRunner({
        vault,
        fs,
        pages: new PageFetcher(http),
        videos: new YtDlpDownloader({ host, fs }),
        ...(o.videoMode ? { videoMode: o.videoMode } : {}),
        ...(o.forced ? { forced: o.forced } : {}),
        ...(o.onProgress ? { onProgress: (_id, p) => o.onProgress?.(p) } : {}),
      }),
    );
  const heard: string[] = [];
  const transcriber: Transcriber = {
    maxBytes: 4,
    extensions: new Set([".mp3", ".mp4"]),
    transcribe: async (audio) => {
      heard.push(audio.name);
      return {
        cues: [{ startMs: 0, endMs: 3000, text: "Hello there, today we talk about auctions" }],
        language: "en",
      };
    },
  };
  const transcribeQueue = (host: YtDlpHost) =>
    queue(
      new TranscribeRunner({
        vault,
        fs,
        transcriber,
        videos: new YtDlpDownloader({ host, fs }),
        hasKey: async () => true,
      }),
    );
  const save = async (text: string, extra = {}) =>
    (await vault.createItem({ text, ...extra })).item.id;

  it("saves the video with metadata, then subtitles become the transcript", async () => {
    const id = await save("https://www.tiktok.com/@a/video/1");
    const host = new FakeHost(fs);
    const progress: number[] = [];
    await fetchQueue(host, { onProgress: (p) => progress.push(p) }).run();
    const e = await vault.readEntry(id);
    expect(e?.item.status.fetch).toBe("done");
    expect(e?.item.kind).toBe("video");
    expect(e?.item.media.map((m) => m.file).sort()).toEqual([
      "media/subs.uk.vtt",
      "media/thumb.jpg",
      "media/video.mp4",
    ]);
    expect(progress).toEqual([-1, 100]);
    expect(await fs.list("/Inbox/.cache/staging")).toEqual([]);
    expect(await vault.readItemLayer(id, "source.info.json")).not.toHaveProperty("formats");
    await transcribeQueue(host).run();
    expect((await vault.readEntry(id))?.transcript).toContain("аукціон наосліп");
    expect(host.jobs).toHaveLength(1);
  });

  it("takes the audio of a local video that is too large for the transcriber", async () => {
    const id = await save("https://youtu.be/abc");
    const host = new FakeHost(fs, {
      "media.info.json": JSON.stringify(INFO),
      "media.mp4": "more than four bytes",
      "audio.mp3": "mp3",
    });
    await fetchQueue(host).run();
    heard.length = 0;
    await transcribeQueue(host).run();
    const e = await vault.readEntry(id);
    expect(e?.item.status.transcribe).toBe("done");
    expect(heard).toEqual(["audio.mp3"]);
    expect(host.jobs[1]?.source).toEqual({ file: e?.item.media[0]?.absolutePath });
  });

  it("downloads the audio from the link when the video is not saved", async () => {
    const id = await save("https://youtu.be/abc", { skipVideo: true });
    const host = new FakeHost(fs, {
      "media.info.json": JSON.stringify(INFO),
      "audio.mp3": "mp3",
    });
    await fetchQueue(host).run();
    await transcribeQueue(host).run();
    expect(host.jobs[1]?.source).toEqual({ url: "https://youtu.be/abc" });
    expect((await vault.readItem(id))?.status.transcribe).toBe("done");
  });

  it("mode off keeps the description; Download video overrides it without duplicates", async () => {
    const id = await save("https://youtu.be/abc");
    const host = new FakeHost(fs);
    await fetchQueue(host, { videoMode: "off" }).run();
    expect((await vault.readItem(id))?.media.some((m) => m.isVideo)).toBe(false);
    await vault.setStep(id, "fetch", "pending");
    await fetchQueue(host, { videoMode: "off", forced: new Set([id]) }).run();
    const roles = (await vault.readItem(id))?.media.map((m) => m.role).sort();
    expect(roles).toEqual(["subtitles", "thumbnail", "video"]);
  });

  it("a cancelled download fails and is not retried by itself", async () => {
    const id = await save("https://youtu.be/abc");
    const host = new FakeHost(fs, undefined, new YtDlpError("canceled", "Canceled"));
    const q = fetchQueue(host);
    expect(await q.run()).toEqual({ kind: "done", processed: 1 });
    const item = await vault.readItem(id);
    expect([item?.status.fetch, item?.errors.fetch]).toEqual(["failed", STEP_CANCELLED]);
    expect(item?.media).toEqual([]);
    await q.run();
    expect(host.jobs).toHaveLength(1);
  });

  it("keeps partial results, but not without the wanted video", async () => {
    const failed = new YtDlpError("ytdlp", "ERROR: Unable to download video subtitles");
    const a = await save("https://youtu.be/a");
    await fetchQueue(new FakeHost(fs, undefined, failed)).run();
    expect((await vault.readItem(a))?.status.fetch).toBe("done");
    const b = await save("https://youtu.be/b");
    await fetchQueue(new FakeHost(fs, { "media.info.json": "{}" }, failed)).run();
    expect((await vault.readItem(b))?.errors.fetch).toBe("Unable to download video subtitles");
  });

  it("explains a video over the size limit and a stuck download", async () => {
    const a = await save("https://youtu.be/a");
    const info = { "media.info.json": JSON.stringify(INFO) };
    const out = "[download] File is larger than max-filesize (9 bytes > 1 bytes). Aborting.";
    await fetchQueue(new FakeHost(fs, info, undefined, out)).run();
    const item = await vault.readItem(a);
    expect([item?.status.fetch, item?.errors.fetch]).toEqual(["done", VIDEO_TOO_LARGE]);
    const b = await save("https://youtu.be/b");
    await fetchQueue(new FakeHost(fs, {}, new YtDlpError("timeout", "timeout"))).run();
    expect((await vault.readItem(b))?.errors.fetch).toBe(DOWNLOAD_TIMEOUT);
  });

  it("does not send Instagram links to yt-dlp, even on a metered network", async () => {
    const id = await save("https://www.instagram.com/reel/ABC/");
    const host = new FakeHost(fs);
    host.metered = true;
    await fetchQueue(host).run();
    expect(host.jobs).toEqual([]);
    expect((await vault.readItem(id))?.status.fetch).toBe("done");
  });
});
