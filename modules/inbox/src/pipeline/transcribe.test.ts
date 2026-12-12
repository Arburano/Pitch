import {
  type AudioFile,
  MissingKey,
  QuotaExceeded,
  type Transcriber,
  type Transcript,
} from "@study/providers";
import { type Cue, hasSpeech, MemoryFs, Vault } from "@study/vault";
import { beforeEach, describe, expect, it } from "vitest";
import { StepQueue } from "./stepQueue";
import {
  type BytesFs,
  TRANSCRIBE_NO_KEY,
  TRANSCRIBE_NO_SPEECH,
  TRANSCRIBE_TOO_LARGE_LOCAL,
  TRANSCRIBE_TOO_LONG,
  TranscribeRunner,
  type VideoSource,
} from "./transcribe";

/** `MemoryFs` з `readBytes`: вміст нулі потрібної довжини (тестам важить лише розмір). */
class BytesMemoryFs extends MemoryFs implements BytesFs {
  async readBytes(path: string): Promise<Uint8Array> {
    return new Uint8Array(await this.size(path));
  }
}

const hello: Cue[] = [
  { startMs: 0, endMs: 1500, text: "Hello there, today we talk about auctions" },
];

class FakeTranscriber implements Transcriber {
  readonly maxBytes = 1000;
  readonly extensions = new Set([".mp3", ".mp4"]);
  calls: AudioFile[] = [];
  constructor(
    private readonly behave: () => Transcript | Error = () => ({
      cues: hello,
      language: "en",
    }),
  ) {}
  async transcribe(audio: AudioFile): Promise<Transcript> {
    this.calls.push(audio);
    const r = this.behave();
    if (r instanceof Error) throw r;
    return r;
  }
}

class FakeVideos implements VideoSource {
  readonly available = true;
  calls: string[] = [];
  constructor(private readonly size = 10) {}
  async audioForTranscript(source: string): Promise<AudioFile> {
    this.calls.push(source);
    return { name: "audio.mp3", bytes: new Uint8Array(this.size) };
  }
}

const subsVtt =
  "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nПривіт усім\n\n00:00:02.000 --> 00:00:04.000\nсьогодні про аукціон наосліп\n";
const musicVtt = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n[Music]\n";

describe("transcribe", () => {
  let fs: BytesMemoryFs;
  let vault: Vault;

  beforeEach(() => {
    fs = new BytesMemoryFs();
    vault = new Vault(fs, "/Inbox", { deviceKind: "phone" });
  });

  const queue = (
    t: Transcriber,
    opts: { videos?: VideoSource; hasKey?: boolean } = {},
  ): StepQueue =>
    new StepQueue({
      vault,
      runner: new TranscribeRunner({
        vault,
        fs,
        transcriber: t,
        hasKey: async () => opts.hasKey ?? true,
        ...(opts.videos ? { videos: opts.videos } : {}),
      }),
    });

  /** Запис з посиланням і вже виконаним `fetch`; файли кладуться як результат fetch. */
  async function fetched(
    url: string,
    files: { name: string; bytes: number | string }[] = [],
    kind?: string,
  ) {
    const captured: { path: string; name: string }[] = [];
    for (const f of files) {
      const path = `/stage/${f.name}`;
      await fs.seed(path, typeof f.bytes === "string" ? f.bytes : new Uint8Array(f.bytes));
      captured.push({ path, name: f.name });
    }
    const { item } = await vault.createItem({
      text: url,
      ...(captured.length > 0 ? { files: captured } : {}),
    });
    if (kind) await vault.saveFetched(item.id, { kind });
    await vault.setStep(item.id, "fetch", "done");
    return item.id;
  }

  const state = async (id: string) => {
    const e = await vault.readEntry(id);
    return {
      status: e?.item.status.transcribe,
      error: e?.item.errors.transcribe,
      text: e?.transcript ?? "",
      language: e?.item.json.source as { language?: string } | undefined,
    };
  };

  it("turns subtitles with speech into the transcript without calling the transcriber", async () => {
    const t = new FakeTranscriber();
    const id = await fetched("https://www.tiktok.com/@a/video/1", [
      { name: "subs.vtt", bytes: subsVtt },
    ]);
    await queue(t).run();
    const s = await state(id);
    expect(s.status).toBe("done");
    expect(s.text).toContain("Привіт усім");
    expect(t.calls).toHaveLength(0);
  });

  it("skips with a hint without a key, then transcribes once the key exists", async () => {
    const videos = new FakeVideos();
    const t = new FakeTranscriber();
    const id = await fetched("https://youtu.be/abc", [], "video");
    await vault.saveFetched(id, { source: { durationSec: 30 } });
    await queue(t, { videos, hasKey: false }).run();
    expect(await state(id)).toMatchObject({ status: "skipped", error: TRANSCRIBE_NO_KEY });

    await queue(t, { videos, hasKey: true }).run();
    const s = await state(id);
    expect(s.status).toBe("done");
    expect(s.text).toContain("auctions");
    expect(s.language?.language).toBe("en");
    expect(t.calls).toHaveLength(1);
    expect(videos.calls).toEqual(["https://youtu.be/abc"]);
  });

  it("skips quietly when there is no audio source (yt-dlp unavailable)", async () => {
    const t = new FakeTranscriber();
    const id = await fetched("https://youtu.be/abc", [], "video");
    await queue(t).run();
    expect(await state(id)).toMatchObject({ status: "skipped" });
    expect((await state(id)).error).toBeUndefined();
  });

  it("skips items without a link", async () => {
    const { item } = await vault.createItem({ text: "just a note" });
    await vault.setStep(item.id, "fetch", "skipped");
    await queue(new FakeTranscriber()).run();
    expect((await state(item.id)).status).toBe("skipped");
  });

  it("waits while fetch is busy", async () => {
    const { item } = await vault.createItem({ text: "https://youtu.be/abc" });
    const t = new FakeTranscriber();
    const out = await queue(t).run();
    expect(out).toMatchObject({ kind: "done", processed: 0 });
    expect(t.calls).toHaveLength(0);
    expect((await state(item.id)).status ?? "pending").toBe("pending");
  });

  it("prefers local audio over video, smaller file first", async () => {
    const t = new FakeTranscriber();
    const id = await fetched("https://example.com/p", [
      { name: "big.mp3", bytes: 300 },
      { name: "small.mp3", bytes: 100 },
      { name: "clip.mp4", bytes: 10 },
    ]);
    await queue(t).run();
    expect(t.calls.map((c) => [c.name, c.bytes.length])).toEqual([["small.mp3", 100]]);
    expect((await state(id)).status).toBe("done");
  });

  it("uses a video file when there is no audio", async () => {
    const t = new FakeTranscriber();
    await fetched("https://example.com/p", [
      { name: "b.mp4", bytes: 50 },
      { name: "a.mp4", bytes: 20 },
    ]);
    await queue(t).run();
    expect(t.calls.map((c) => c.name)).toEqual(["a.mp4"]);
  });

  it("rejects a local file over maxBytes when yt-dlp is unavailable", async () => {
    const t = new FakeTranscriber();
    const id = await fetched("https://example.com/p", [{ name: "huge.mp3", bytes: 5000 }]);
    await queue(t).run();
    expect(await state(id)).toMatchObject({ status: "failed", error: TRANSCRIBE_TOO_LARGE_LOCAL });
    expect(t.calls).toHaveLength(0);
  });

  it("re-encodes an oversized local file through yt-dlp, or says it is too long", async () => {
    const t = new FakeTranscriber();
    const videos = new FakeVideos(10);
    const id = await fetched("https://example.com/p", [{ name: "huge.mp3", bytes: 5000 }]);
    await queue(t, { videos }).run();
    expect((await state(id)).status).toBe("done");
    expect(videos.calls).toEqual([expect.stringContaining("huge.mp3")]);

    const long = await fetched("https://example.com/q", [{ name: "huge.mp3", bytes: 5000 }]);
    await queue(t, { videos: new FakeVideos(2000) }).run();
    expect(await state(long)).toMatchObject({ status: "failed", error: TRANSCRIBE_TOO_LONG });
  });

  it("marks an empty or speechless transcript as skipped with noSpeech and writes no VTT", async () => {
    for (const cues of [[], [{ startMs: 0, endMs: 1000, text: "Thank you." }]] as Cue[][]) {
      const t = new FakeTranscriber(() => ({ cues }));
      const id = await fetched(`https://example.com/${cues.length}`, [
        { name: "a.mp3", bytes: 10 },
      ]);
      await queue(t).run();
      const s = await state(id);
      expect(s).toMatchObject({ status: "skipped", error: TRANSCRIBE_NO_SPEECH, text: "" });
    }
  });

  it("falls back to audio when subtitles carry no speech", async () => {
    const t = new FakeTranscriber();
    const id = await fetched("https://example.com/p", [
      { name: "subs.vtt", bytes: musicVtt },
      { name: "a.mp3", bytes: 10 },
    ]);
    expect(hasSpeech("[Music]")).toBe(false);
    await queue(t).run();
    expect((await state(id)).status).toBe("done");
    expect(t.calls).toHaveLength(1);
  });

  it("skips speechless subtitles without a key as noKey, not as an error", async () => {
    const t = new FakeTranscriber();
    const id = await fetched("https://example.com/p", [
      { name: "subs.vtt", bytes: musicVtt },
      { name: "a.mp3", bytes: 10 },
    ]);
    await queue(t, { hasKey: false }).run();
    expect(await state(id)).toMatchObject({ status: "skipped", error: TRANSCRIBE_NO_KEY });
  });

  it("maps a transcriber MissingKey to skipped(noKey)", async () => {
    const t = new FakeTranscriber(() => new MissingKey("No Groq key"));
    const id = await fetched("https://example.com/p", [{ name: "a.mp3", bytes: 10 }]);
    const out = await queue(t).run();
    expect(out.kind).toBe("done");
    expect(await state(id)).toMatchObject({ status: "skipped", error: TRANSCRIBE_NO_KEY });
  });

  it("propagates QuotaExceeded so the queue waits", async () => {
    const retryAt = new Date(Date.now() + 60_000);
    const t = new FakeTranscriber(() => new QuotaExceeded("limit", retryAt));
    const id = await fetched("https://example.com/p", [{ name: "a.mp3", bytes: 10 }]);
    const out = await queue(t).run();
    expect(out).toMatchObject({ kind: "waiting_quota", retryAt });
    expect((await state(id)).status).toBe("waiting_quota");
  });

  it("skips speechless subtitles without any audio as noSpeech", async () => {
    const id = await fetched("https://example.com/p", [{ name: "subs.vtt", bytes: musicVtt }]);
    await queue(new FakeTranscriber()).run();
    expect(await state(id)).toMatchObject({ status: "skipped", error: TRANSCRIBE_NO_SPEECH });
  });

  it("cleans the staging directory after TranscribeFailed", async () => {
    await fetched("https://example.com/p", [{ name: "huge.mp3", bytes: 5000 }]);
    await queue(new FakeTranscriber()).run();
    expect(await fs.list("/Inbox/.cache/staging")).toEqual([]);
  });

  it("cleans the staging directory", async () => {
    const t = new FakeTranscriber();
    await fetched("https://example.com/p", [{ name: "a.mp3", bytes: 10 }]);
    await queue(t).run();
    expect(await fs.list("/Inbox/.cache/staging")).toEqual([]);
  });
});
