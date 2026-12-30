import { DownloadFailed, type HttpClient, PageFetcher, response } from "@study/providers";
import { MemoryFs, Vault } from "@study/vault";
import { beforeEach, describe, expect, it } from "vitest";
import {
  FetchRunner,
  gotNothing,
  hasFetchedText,
  type VideoDownloader,
  type VideoFetch,
} from "./fetch";
import { StepQueue } from "./stepQueue";

const paragraph =
  "The blind auction is a game show format where players bid on containers whose contents they cannot see before the hammer falls. ";
const articleHtml = `<html><head><meta property="og:title" content="Blind auctions explained">
<meta property="og:image" content="https://example.com/cover.png"></head>
<body><article><h1>Blind auctions explained</h1><p>${paragraph.repeat(5)}</p></article></body></html>`;
const loginWall =
  '<html><head><title>Instagram</title></head><body><div id="root"></div></body></html>';
const igEmbed = `<html><body><span class="UsernameText">stage.design</span>
<img class="EmbeddedMediaImage" src="https://scontent.cdninstagram.com/a.jpg">
<div class="Caption"><a class="CaptionUsername">stage.design</a><br/>Light tunnel for the final round</div></body></html>`;

/** Сторінка поста спільноти YouTube (форма `ytInitialData` як на youtube.com). */
const ytPost = `<html><script>var ytInitialData = ${JSON.stringify({
  contents: {
    backstagePostThreadRenderer: {
      post: {
        backstagePostRenderer: {
          postId: "Ugkx1",
          authorText: { runs: [{ text: "CleverMind" }] },
          contentText: {
            runs: [
              { text: "Proof: " },
              {
                text: "https://x.org/a...",
                navigationEndpoint: {
                  urlEndpoint: {
                    url: "https://www.youtube.com/redirect?q=https%3A%2F%2Fx.org%2Fa%2F1",
                  },
                },
              },
            ],
          },
          backstageAttachment: {
            backstageImageRenderer: {
              image: { thumbnails: [{ url: "https://yt3.ggpht.com/p", width: 800 }] },
            },
          },
        },
      },
    },
  },
})};</script></html>`;

const posts: { url: string; cookie: string | undefined; agent: string | undefined }[] = [];

const http: HttpClient = {
  request: async ({ url, headers }) => {
    if (url.includes("ggpht.com"))
      return response(200, new Uint8Array([4, 5]), { "content-type": "image/jpeg" }, url);
    if (url.includes("youtube.com/post/"))
      posts.push({ url, cookie: headers?.Cookie, agent: headers?.["User-Agent"] });
    if (url.includes("youtube.com/post/"))
      return response(200, ytPost, { "content-type": "text/html" }, url);
    if (url.includes("cdninstagram") || url.endsWith(".png")) {
      return response(
        200,
        new Uint8Array([1, 2, 3]),
        { "content-type": url.endsWith(".png") ? "image/png" : "image/jpeg" },
        url,
      );
    }
    if (url.includes("/embed/"))
      return response(200, igEmbed, { "content-type": "text/html" }, url);
    if (url.includes("instagram.com"))
      return response(200, loginWall, { "content-type": "text/html" }, url);
    if (url.includes("empty.example"))
      return response(200, "<html/>", { "content-type": "text/html" }, url);
    return response(200, articleHtml, { "content-type": "text/html" }, url);
  },
};

class FakeVideos implements VideoDownloader {
  readonly available = true;
  readonly calls: { url: string; withVideo: boolean }[] = [];
  constructor(
    private readonly fs: MemoryFs,
    private readonly opts: { noVideo?: boolean; metered?: boolean } = {},
  ) {}
  async isMetered() {
    return this.opts.metered ?? false;
  }
  async fetch(url: string, dir: string, o: { withVideo: boolean }): Promise<VideoFetch> {
    this.calls.push({ url, withVideo: o.withVideo });
    if (this.opts.noVideo) throw new DownloadFailed("There is no video", true);
    await this.fs.writeBytes(`${dir}/thumb.jpg`, new Uint8Array([1]));
    await this.fs.writeText(
      `${dir}/subs.uk.vtt`,
      "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nПривіт\n",
    );
    const files: VideoFetch["files"] = [
      { path: `${dir}/thumb.jpg`, name: "thumb.jpg", role: "thumbnail" },
      { path: `${dir}/subs.uk.vtt`, name: "subs.uk.vtt", role: "subtitles", mime: "text/vtt" },
    ];
    if (o.withVideo) {
      await this.fs.writeBytes(`${dir}/media.mp4`, new Uint8Array([0, 0, 1]));
      files.push({ path: `${dir}/media.mp4`, name: "video.mp4", role: "video", durationSec: 61 });
    }
    return {
      files,
      content: "# Blind auction\n\nShow maker\n\nHow a blind auction works.",
      info: { title: "Blind auction", duration: 61 },
      source: { title: "Blind auction", author: "Show maker", durationSec: 61, language: "uk" },
      hasVideo: o.withVideo,
    };
  }
}

describe("fetch", () => {
  let fs: MemoryFs;
  let vault: Vault;

  beforeEach(() => {
    fs = new MemoryFs();
    vault = new Vault(fs, "/Inbox", { deviceKind: "phone" });
  });

  const run = (
    videos?: VideoDownloader,
    extra: Partial<ConstructorParameters<typeof FetchRunner>[0]> = {},
  ) =>
    new StepQueue({
      vault,
      runner: new FetchRunner({
        vault,
        fs,
        pages: new PageFetcher(http),
        ...(videos ? { videos } : {}),
        ...extra,
      }),
    }).run();

  it("reads an article link as a page with its preview image", async () => {
    const { item } = await vault.createItem({ text: "https://example.com/a" });
    await run();
    const e = await vault.readEntry(item.id);
    expect(e?.item.status.fetch).toBe("done");
    expect(e?.item.kind).toBe("article");
    expect(e?.item.sourceTitle).toBe("Blind auctions explained");
    expect(e?.item.media.map((m) => [m.name, m.role, m.mime])).toEqual([
      ["thumb.png", "thumbnail", "image/png"],
    ]);
    expect(e?.fetched.startsWith("# Blind auctions explained")).toBe(true);
    expect(await fs.list("/Inbox/.cache/staging")).toEqual([]);
    expect(e && gotNothing(e)).toBe(false);
  });

  it("reads a YouTube community post from its page, never yt-dlp", async () => {
    const videos = new FakeVideos(fs);
    const { item } = await vault.createItem({ text: "https://youtube.com/post/Ugkx1?is=abc" });
    expect(item.kind).toBe("post");
    await run(videos);
    const e = await vault.readEntry(item.id);
    expect(e?.item.status.fetch).toBe("done");
    expect(e?.item.kind).toBe("post");
    expect(e?.item.author).toBe("CleverMind");
    expect(e?.fetched).toContain("Proof: https://x.org/a/1");
    expect(e?.item.media.map((m) => [m.name, m.role])).toEqual([["image.jpg", "image"]]);
    expect(videos.calls).toEqual([]);
    // Згода на cookie вже «дана», і одразу www — без переходу, що її загубив би.
    expect(posts.at(-1)).toEqual({
      url: "https://www.youtube.com/post/Ugkx1?is=abc",
      cookie: "SOCS=CAI",
      // Мобільний UA YouTube перекинув би на m.youtube.com, і cookie загубилася б.
      agent: expect.not.stringContaining("Mobile"),
    });
  });

  it("downloads a video link with metadata and subtitles", async () => {
    const videos = new FakeVideos(fs);
    const { item } = await vault.createItem({ text: "https://youtu.be/abc" });
    await run(videos);
    const saved = await vault.readItem(item.id);
    expect(videos.calls).toEqual([{ url: "https://youtu.be/abc", withVideo: true }]);
    expect(saved?.kind).toBe("video");
    expect(saved?.durationSec).toBe(61);
    expect(saved?.media.map((m) => m.role)).toEqual(["thumbnail", "subtitles", "video"]);
  });

  it("keeps only the preview for Don't download", async () => {
    const videos = new FakeVideos(fs);
    await vault.createItem({ text: "https://youtu.be/abc", skipVideo: true });
    await run(videos);
    expect(videos.calls[0]?.withVideo).toBe(false);
  });

  it("makes videos wait for Wi-Fi on metered networks", async () => {
    const videos = new FakeVideos(fs, { metered: true });
    const { item } = await vault.createItem({ text: "https://youtu.be/abc" });
    const out = await run(videos);
    expect(out.kind).toBe("done");
    expect(out.kind === "done" && out.nextRetryAt).toBeInstanceOf(Date);
    expect(videos.calls).toEqual([]);
    expect((await vault.readItem(item.id))?.status.fetch).toBe("pending");
    await run(videos, { forced: new Set([item.id]) });
    expect(videos.calls).toHaveLength(1);
  });

  it("falls back to the page for posts without a video", async () => {
    const { item } = await vault.createItem({ text: "https://x.com/a/status/1" });
    await run(new FakeVideos(fs, { noVideo: true }));
    expect((await vault.readItem(item.id))?.status.fetch).toBe("done");
  });

  it("reads an Instagram photo post from its embed view", async () => {
    const { item } = await vault.createItem({ text: "https://www.instagram.com/p/ABC/" });
    await run();
    const e = await vault.readEntry(item.id);
    expect(e?.item.kind).toBe("post");
    expect(e?.item.media.map((m) => [m.name, m.role])).toEqual([["image.jpg", "image"]]);
    expect(e?.fetched).toContain("Light tunnel");
  });

  it("fails links with nothing readable and skips items without a link", async () => {
    const empty = (await vault.createItem({ text: "https://empty.example/" })).item;
    const note = (await vault.createItem({ text: "just a note" })).item;
    await run();
    const failed = await vault.readItem(empty.id);
    expect(failed?.status.fetch).toBe("failed");
    expect(failed?.errors.fetch).toBe("Nothing readable at this link");
    expect((await vault.readItem(note.id))?.status.fetch).toBe("skipped");
  });

  it("tells a title-only page from real text", () => {
    expect(hasFetchedText("# Instagram")).toBe(false);
    expect(hasFetchedText("# Title\n\nThree real words here")).toBe(true);
    expect(hasFetchedText("# Заголовок\n\nТри справжні слова")).toBe(true);
  });
});
