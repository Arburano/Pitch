import { describe, expect, it } from "vitest";
import { BadResponse } from "./errors";
import { type HttpClient, response } from "./http";
import { decodeHtml, extractPage, PageFetcher, pageToMarkdown, readable } from "./page";

const paragraph =
  "The blind auction is a game show format where players bid on containers whose contents they cannot see before the hammer falls. ";

const articleHtml = `
<html><head>
<title>Ignored</title>
<meta property="og:title" content="Blind auctions explained">
<meta property="og:site_name" content="Show Weekly">
<meta name="author" content="Ann Writer">
<meta property="article:published_time" content="2026-11-30T10:00:00Z">
<meta property="og:image" content="/cover.jpg">
</head><body>
<nav class="menu"><a href="/">Home</a> <a href="/a">About</a></nav>
<article>
<h1>Blind auctions explained</h1>
<p>${paragraph.repeat(3)}</p>
<h2>Rules</h2>
<p>${paragraph.repeat(2)}</p>
<ul><li>Bids are hidden</li><li>Highest bid wins</li></ul>
</article>
<footer class="footer">Copyright and cookies</footer>
</body></html>`;

describe("page extract", () => {
  it("finds the article, metadata and drops navigation", () => {
    const page = extractPage(articleHtml, "https://example.com/a");
    expect(page.title).toBe("Blind auctions explained");
    expect(page.siteName).toBe("Show Weekly");
    expect(page.author).toBe("Ann Writer");
    expect(page.publishedAt?.toISOString()).toBe("2026-11-30T10:00:00.000Z");
    expect(page.imageUrl).toBe("https://example.com/cover.jpg");
    expect(page.text).toContain("## Rules");
    expect(page.text).toContain("- Highest bid wins");
    expect(page.text).not.toContain("Home");
    expect(page.text).not.toContain("cookies");
    const md = pageToMarkdown(page);
    expect(md.startsWith("# Blind auctions explained")).toBe(true);
    // Власний h1 статті повторює назву й відкидається.
    expect(md.match(/# Blind auctions explained/g)).toHaveLength(1);
    expect(readable(page)).toBe(true);
  });

  it("treats a login wall as unreadable", () => {
    const page = extractPage(
      '<html><head><title>Instagram</title></head><body><div id="root"></div></body></html>',
      "https://instagram.com/p/x",
    );
    expect(page.title).toBe("Instagram");
    expect(readable(page)).toBe(false);
    expect(readable(extractPage("<html/>", "https://empty.example/"))).toBe(false);
  });

  it("decodes windows-1251 pages", () => {
    const bytes = new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xb3, 0xf2]); // «Привіт»
    expect(decodeHtml(bytes, "text/html; charset=windows-1251")).toBe("Привіт");
  });
});

describe("PageFetcher", () => {
  const client = (status: number, body: string, type = "text/html; charset=utf-8"): HttpClient => ({
    request: async (req) => response(status, body, { "Content-Type": type }, req.url),
  });

  it("fetches and extracts with a browser user agent", async () => {
    let ua: string | undefined;
    const http: HttpClient = {
      request: async (req) => {
        ua = req.headers?.["User-Agent"];
        return response(
          200,
          articleHtml,
          { "content-type": "text/html" },
          "https://example.com/final",
        );
      },
    };
    const page = await new PageFetcher(http).fetch("https://example.com/a");
    expect(page.url).toBe("https://example.com/final");
    expect(ua).toContain("Mobile Safari");
  });

  it("rejects HTTP errors and non-HTML", async () => {
    await expect(
      new PageFetcher(client(404, "")).fetch("https://example.com/a"),
    ).rejects.toBeInstanceOf(BadResponse);
    await expect(
      new PageFetcher(client(200, "%PDF", "application/pdf")).fetch("https://example.com/a"),
    ).rejects.toThrow(/Not a web page/);
  });

  it("downloads only images", async () => {
    expect(
      await new PageFetcher(client(200, "x", "image/jpeg; q=1")).downloadImage("https://x/a.jpg"),
    ).toMatchObject({
      mime: "image/jpeg",
    });
    expect(
      await new PageFetcher(client(200, "x", "text/html")).downloadImage("https://x/a.jpg"),
    ).toBeNull();
  });
});

describe("instagram embed", () => {
  const embed = `
<html><body><div class="Embed">
<div class="Header"><span class="UsernameText">stage.design</span></div>
<div class="EmbeddedMedia"><img class="EmbeddedMediaImage" alt="Photo"
 src="https://scontent.cdninstagram.com/v/t51/a.jpg"></div>
<div class="Caption"><a class="CaptionUsername" href="#">stage.design</a>
<br/>Light tunnel for the final round<br/>#stage #lighting
<div class="CaptionComments">View all 12 comments</div></div>
</div></body></html>`;

  it("builds the embed URL for posts and reels only", async () => {
    const { instagramEmbed } = await import("./page");
    expect(instagramEmbed("https://www.instagram.com/reel/ABC/?igsh=1")).toBe(
      "https://www.instagram.com/p/ABC/embed/captioned/",
    );
    expect(instagramEmbed("https://www.instagram.com/stage.design/")).toBeNull();
    expect(instagramEmbed("https://example.com/p/ABC")).toBeNull();
  });

  it("reads caption, author and picture", async () => {
    const { extractInstagramEmbed } = await import("./page");
    const page = extractInstagramEmbed(embed, "https://www.instagram.com/p/ABC/embed/captioned/");
    expect(page.title).toBe("Instagram: stage.design");
    expect(page.text).toBe("Light tunnel for the final round\n#stage #lighting");
    expect(page.imageUrl).toBe("https://scontent.cdninstagram.com/v/t51/a.jpg");
    expect(readable(page)).toBe(true);
  });
});
