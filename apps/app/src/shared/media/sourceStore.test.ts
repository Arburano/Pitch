import { beforeEach, describe, expect, it } from "vitest";
import { usePlayerSource } from "./sourceStore";

const SRT = "1\n00:00:01,000 --> 00:00:02,000\nHello\n";
const store = () => usePlayerSource.getState();

describe("player source pairing", () => {
  beforeEach(() => usePlayerSource.setState({ video: null, subtitles: null, offsetMs: 0 }));

  it("drops subtitles watched with a previous video when the video changes", () => {
    store().setVideoUrl("https://youtu.be/aaaaaaaaaaa");
    store().setSubtitleText("a.srt", SRT);
    store().confirm();
    store().setVideoUrl("https://youtu.be/bbbbbbbbbbb");
    expect(store().subtitles).toBeNull();
  });

  it("keeps subtitles chosen in this picker visit, before or after the video", () => {
    store().setVideoUrl("https://youtu.be/aaaaaaaaaaa");
    store().setSubtitleText("a.srt", SRT);
    store().confirm();
    // нове відкриття вибору: спершу субтитри, потім відео
    store().setSubtitleText("b.srt", SRT);
    store().setVideoUrl("https://youtu.be/bbbbbbbbbbb");
    expect(store().subtitles?.name).toBe("b.srt");
  });

  it("keeps subtitles when the same video is chosen again", () => {
    store().setVideoUrl("https://youtu.be/aaaaaaaaaaa");
    store().setSubtitleText("a.srt", SRT);
    store().confirm();
    store().setVideoUrl("https://www.youtube.com/watch?v=aaaaaaaaaaa");
    expect(store().subtitles?.name).toBe("a.srt");
  });

  it("rejects non-http links and unparsable subtitles", () => {
    expect(store().setVideoUrl("javascript:alert(1)")).toBe(false);
    expect(store().setSubtitleText("x.srt", "nothing here")).toBe(0);
    expect(store().subtitles).toBeNull();
  });
});
