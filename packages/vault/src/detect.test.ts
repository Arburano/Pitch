import { describe, expect, it } from "vitest";
import {
  canonicalizeUrl,
  detectSource,
  firstUrl,
  isBareUrl,
  prefersYtDlp,
  youtubePostId,
} from "./detect";

const platformOf = (url: string) => detectSource(new URL(url)).platform;

describe("detectSource", () => {
  it("detects platforms from the ingestion table", () => {
    expect(platformOf("https://www.youtube.com/watch?v=1")).toBe("youtube");
    expect(platformOf("https://youtu.be/1")).toBe("youtube");
    expect(platformOf("https://m.youtube.com/shorts/1")).toBe("youtube");
    expect(platformOf("https://vm.tiktok.com/ZM1/")).toBe("tiktok");
    expect(platformOf("https://www.instagram.com/reel/abc/")).toBe("instagram");
    expect(platformOf("https://pin.it/xyz")).toBe("pinterest");
    expect(platformOf("https://www.pinterest.co.uk/pin/1/")).toBe("pinterest");
    expect(platformOf("https://old.reddit.com/r/a/comments/1/x/")).toBe("reddit");
    expect(platformOf("https://x.com/a/status/1")).toBe("x");
    expect(platformOf("https://twitter.com/a/status/1")).toBe("x");
    expect(platformOf("https://t.me/channel/42")).toBe("telegram");
    expect(platformOf("https://chatgpt.com/share/abc")).toBe("ai_chat");
    expect(platformOf("https://claude.ai/share/abc")).toBe("ai_chat");
    expect(platformOf("https://example.com/post")).toBe("web");
  });

  it("treats instagram reels as videos and posts as posts", () => {
    expect(detectSource(new URL("https://instagram.com/reel/1")).kind).toBe("video");
    expect(detectSource(new URL("https://instagram.com/p/1")).kind).toBe("post");
  });
});

describe("urls in text", () => {
  it("finds the first URL without trailing punctuation", () => {
    expect(firstUrl("look: https://example.com/a?b=1). nice")?.toString()).toBe(
      "https://example.com/a?b=1",
    );
    expect(firstUrl("no links here")).toBeNull();
    expect(isBareUrl("  https://example.com  ")).toBe(true);
    expect(isBareUrl("see https://example.com")).toBe(false);
  });

  it("drops tracking params and the fragment", () => {
    expect(
      canonicalizeUrl(new URL("https://Example.com/a?utm_source=x&id=5&fbclid=1#top")).toString(),
    ).toBe("https://example.com/a?id=5");
    expect(canonicalizeUrl(new URL("https://youtu.be/abc?si=xyz")).toString()).toBe(
      "https://youtu.be/abc",
    );
  });

  it("prefers yt-dlp for video sites", () => {
    expect(prefersYtDlp(new URL("https://vimeo.com/1"))).toBe(true);
    expect(prefersYtDlp(new URL("https://www.reddit.com/r/a"))).toBe(true);
    expect(prefersYtDlp(new URL("https://example.com/a"))).toBe(false);
  });
});

describe("youtube community posts", () => {
  it("are posts read without yt-dlp", () => {
    const post = new URL("https://youtube.com/post/UgkxABC?si=x");
    expect(youtubePostId(post)).toBe("UgkxABC");
    expect(detectSource(post).kind).toBe("post");
    expect(prefersYtDlp(post)).toBe(false);
    expect(youtubePostId(new URL("https://m.youtube.com/@a/community?lb=U1"))).toBe("U1");
    expect(youtubePostId(new URL("https://youtube.com/channel/UC1/posts?lb=U2"))).toBe("U2");
    expect(youtubePostId(new URL("https://youtube.com/watch?v=1"))).toBeNull();
    expect(prefersYtDlp(new URL("https://youtu.be/1"))).toBe(true);
  });
});
