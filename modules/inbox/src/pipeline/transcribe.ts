import { type AudioFile, MissingKey, type Transcriber } from "@study/providers";
import {
  type Cue,
  extension,
  hasSpeech,
  type ItemEntry,
  join,
  type MediaFile,
  parseVtt,
  prefersYtDlp,
  toVtt,
  type Vault,
  type VaultFs,
} from "@study/vault";
import type { StepPlan, StepRunner } from "./stepQueue";

/** Тексти пишуться в `item.json` (`errors.transcribe`), а UI порівнює з ними: не змінювати без `schemaVersion`. */
export const TRANSCRIBE_NO_KEY = "Add a Groq key in Settings to transcribe";
export const TRANSCRIBE_NO_SPEECH = "No speech found";
export const TRANSCRIBE_TOO_LARGE_LOCAL = "This file is too large to transcribe on this device";
export const TRANSCRIBE_TOO_LONG =
  "Too long for free transcription (over 25 MB of audio, about 1.5 hours)";

/** Крок не зміг дати аудіо потрібного розміру; текст потрапляє в `errors.transcribe` (крок `failed`). */
export class TranscribeFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TranscribeFailed";
  }
}

/** Витяг аудіо з посилання (yt-dlp): за інтерфейсом, на цій платформі поки недоступний. */
export interface VideoSource {
  readonly available: boolean;
  /** `source` — URL або шлях до локального файлу; результат лягає в `dir`. */
  audioForTranscript(
    source: string,
    dir: string,
    onProgress?: (percent: number) => void,
  ): Promise<AudioFile>;
}

/** `VaultFs` з читанням байтів (поточний `VaultFs` його не має — див. звіт задачі). */
export interface BytesFs extends VaultFs {
  readBytes(path: string): Promise<Uint8Array>;
}

const UNAVAILABLE: VideoSource = {
  available: false,
  audioForTranscript: async () => {
    throw new TranscribeFailed(TRANSCRIBE_TOO_LARGE_LOCAL);
  },
};

/** Менший файл першим; невідомий розмір = 0 (як у Flutter). */
function bySize(a: MediaFile, b: MediaFile): number {
  return (a.bytes ?? 0) - (b.bytes ?? 0);
}

/**
 * Крок `transcribe`: субтитри з мовленням → `transcript.vtt`; інакше аудіо (локальний файл або yt-dlp)
 * → Groq Whisper. Приватні записи пропускає ядро черги.
 */
export class TranscribeRunner implements StepRunner {
  readonly step = "transcribe";
  readonly skipsPrivate = true;
  readonly marksRunning = true;
  private keyReady = false;

  constructor(
    private readonly opts: {
      vault: Vault;
      fs: BytesFs;
      transcriber: Transcriber;
      videos?: VideoSource;
      hasKey: () => Promise<boolean>;
      onProgress?: (itemId: string, percent: number) => void;
    },
  ) {}

  private get videos(): VideoSource {
    return this.opts.videos ?? UNAVAILABLE;
  }

  async prepare(): Promise<void> {
    this.keyReady = await this.opts.hasKey();
  }

  private subtitles(entry: ItemEntry): MediaFile | undefined {
    return entry.item.media.find((m) => m.isSubtitles);
  }

  /** Локальне аудіо чи відео запису (спершу аудіо), менше першим. */
  private localMedia(entry: ItemEntry): MediaFile | undefined {
    const media = entry.item.media;
    const audio = media.filter((m) => m.isAudio).sort(bySize);
    const video = media.filter((m) => m.isVideo).sort(bySize);
    return audio[0] ?? video[0];
  }

  private canGetAudio(entry: ItemEntry): boolean {
    if (this.localMedia(entry)) return true;
    const { url, kind, durationSec } = entry.item;
    return (
      url !== undefined &&
      URL.canParse(url) &&
      this.videos.available &&
      prefersYtDlp(new URL(url)) &&
      (kind === "video" || durationSec !== undefined)
    );
  }

  plan(entry: ItemEntry): StepPlan {
    const item = entry.item;
    const fetchState = item.status.fetch;
    if (
      item.url !== undefined &&
      (fetchState === "pending" || fetchState === "running" || fetchState === "waiting_quota")
    )
      return { kind: "wait" };
    if (this.subtitles(entry)) return { kind: "run" };
    if (!this.canGetAudio(entry)) return { kind: "skip" };
    if (!this.keyReady) return { kind: "skip", reason: TRANSCRIBE_NO_KEY };
    return { kind: "run" };
  }

  async run(entry: ItemEntry): Promise<void> {
    const { vault, fs, transcriber } = this.opts;
    const id = entry.item.id;

    const subs = this.subtitles(entry);
    if (subs) {
      const cues = parseVtt(await fs.readText(subs.absolutePath));
      if (hasSpeech(cues.map((c) => c.text).join("\n"))) {
        await vault.saveTranscript(id, toVtt(cues));
        return;
      }
      // Субтитри без мовлення: пробуємо аудіо, якщо воно є.
      if (!this.canGetAudio(entry)) {
        await vault.setStep(id, this.step, "skipped", { error: TRANSCRIBE_NO_SPEECH });
        return;
      }
    }
    if (!this.keyReady) {
      await vault.setStep(id, this.step, "skipped", { error: TRANSCRIBE_NO_KEY });
      return;
    }

    const dir = join(vault.root, ".cache", "staging", `audio-${id}`);
    await fs.remove(dir, { recursive: true });
    await fs.mkdir(dir);
    try {
      const audio = await this.audioFor(entry, dir);
      if (audio.bytes.length > transcriber.maxBytes)
        throw new TranscribeFailed(TRANSCRIBE_TOO_LONG);
      let result: { cues: Cue[]; language?: string };
      try {
        result = await transcriber.transcribe(audio);
      } catch (e) {
        if (e instanceof MissingKey) {
          await vault.setStep(id, this.step, "skipped", { error: TRANSCRIBE_NO_KEY });
          return;
        }
        throw e;
      }
      if (result.cues.length === 0 || !hasSpeech(result.cues.map((c) => c.text).join("\n"))) {
        await vault.setStep(id, this.step, "skipped", { error: TRANSCRIBE_NO_SPEECH });
        return;
      }
      await vault.saveTranscript(id, toVtt(result.cues), result.language);
    } finally {
      await fs.remove(dir, { recursive: true });
    }
  }

  private async audioFor(entry: ItemEntry, dir: string): Promise<AudioFile> {
    const { fs, transcriber, onProgress } = this.opts;
    const id = entry.item.id;
    const progress = onProgress ? (p: number) => onProgress(id, p) : undefined;
    const local = this.localMedia(entry);
    if (local) {
      const path = local.absolutePath;
      const size = await fs.size(path);
      if (size <= transcriber.maxBytes && transcriber.extensions.has(extension(path))) {
        return { name: local.name, bytes: await fs.readBytes(path) };
      }
      if (!this.videos.available) throw new TranscribeFailed(TRANSCRIBE_TOO_LARGE_LOCAL);
      return this.videos.audioForTranscript(path, dir, progress);
    }
    return this.videos.audioForTranscript(entry.item.url ?? "", dir, progress);
  }
}
