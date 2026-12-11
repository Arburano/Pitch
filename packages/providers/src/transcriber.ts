import type { RateLimiter } from "@study/core";
import type { Cue } from "@study/vault";
import { BadResponse, InvalidKey, MissingKey, NetworkError, QuotaExceeded } from "./errors";
import { type HttpClient, jsonOf } from "./http";
import type { KeySource } from "./llm";

export interface Transcript {
  cues: Cue[];
  /** ISO 639-1, якщо провайдер визначив мову. */
  language?: string;
}

export interface AudioFile {
  name: string;
  bytes: Uint8Array;
}

/** Мовлення → текст (Groq Whisper; Mistral Voxtral пізніше). Кидає `ProviderError`. */
export interface Transcriber {
  /** Найбільший файл, який приймає провайдер. */
  readonly maxBytes: number;
  /** Типи файлів, які провайдер приймає як є. */
  readonly extensions: ReadonlySet<string>;
  transcribe(audio: AudioFile, language?: string): Promise<Transcript>;
}

export const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/audio/transcriptions";
/** Безкоштовно: 20 запитів на хвилину, 2000 на день. */
export const GROQ_LIMIT = { perMinute: 20, perDay: 2000 };

/** Groq Whisper: `POST /openai/v1/audio/transcriptions`. */
export class GroqTranscriber implements Transcriber {
  readonly maxBytes = 25 * 1024 * 1024;
  readonly extensions = new Set([
    ".flac",
    ".mp3",
    ".mp4",
    ".mpeg",
    ".mpga",
    ".m4a",
    ".ogg",
    ".opus",
    ".wav",
    ".webm",
  ]);

  constructor(
    private readonly opts: {
      http: HttpClient;
      apiKey: KeySource;
      limiter: RateLimiter;
      model?: string;
      clock?: () => Date;
    },
  ) {}

  get model(): string {
    return this.opts.model ?? "whisper-large-v3-turbo";
  }

  get limiterKey(): string {
    return `groq.${this.model}`;
  }

  async transcribe(audio: AudioFile, language?: string): Promise<Transcript> {
    const key = await this.opts.apiKey();
    if (!key) throw new MissingKey("No Groq key");
    const wait = this.opts.limiter.tryAcquire(this.limiterKey);
    if (wait) throw new QuotaExceeded("Groq daily or minute budget used up", wait);
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(audio.bytes)]), audio.name);
    form.append("model", this.model);
    form.append("response_format", "verbose_json");
    form.append("temperature", "0");
    if (language) form.append("language", language);
    const res = await this.opts.http.request({
      method: "POST",
      url: GROQ_ENDPOINT,
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      timeoutMs: 5 * 60_000,
    });
    const body = jsonOf(res) as Record<string, unknown> | null;
    const err =
      body && typeof body.error === "object" ? (body.error as Record<string, unknown>) : null;
    const message = err ? String(err.message) : `HTTP ${res.status}`;
    if (res.status === 200) {
      if (!body) throw new BadResponse("Groq returned no JSON");
      return parseGroq(body);
    }
    if (res.status === 401 || res.status === 403) throw new InvalidKey(message);
    if (res.status === 413) throw new BadResponse(`Audio too large for Groq: ${message}`);
    if (res.status === 429) {
      const now = (this.opts.clock ?? (() => new Date()))().getTime();
      const after = Number.parseFloat(res.header("retry-after") ?? "");
      const retry = new Date(now + (Number.isNaN(after) ? 60_000 : Math.ceil(after * 1000)));
      this.opts.limiter.blockUntil(this.limiterKey, retry);
      throw new QuotaExceeded(message, retry);
    }
    if (res.status >= 500) throw new NetworkError(message);
    throw new BadResponse(message);
  }
}

const ISO: Record<string, string> = {
  ukrainian: "uk",
  english: "en",
  russian: "ru",
  polish: "pl",
  german: "de",
  french: "fr",
  spanish: "es",
  italian: "it",
  portuguese: "pt",
  turkish: "tr",
  japanese: "ja",
  korean: "ko",
  chinese: "zh",
  czech: "cs",
  dutch: "nl",
  arabic: "ar",
};

/** `verbose_json`: сегменти з початком і кінцем у секундах. */
export function parseGroq(json: Record<string, unknown>): Transcript {
  const segments = Array.isArray(json.segments) ? json.segments : [];
  const cues: Cue[] = [];
  const ms = (v: unknown) => Math.round((typeof v === "number" ? v : 0) * 1000);
  for (const raw of segments) {
    if (!raw || typeof raw !== "object") continue;
    const s = raw as Record<string, unknown>;
    const text = typeof s.text === "string" ? s.text.trim() : "";
    if (text === "" || likelyNoise(s)) continue;
    cues.push({ startMs: ms(s.start), endMs: ms(s.end), text });
  }
  const text = typeof json.text === "string" ? json.text.trim() : "";
  if (cues.length === 0 && segments.length === 0 && text !== "")
    cues.push({ startMs: 0, endMs: ms(json.duration), text });
  const name = typeof json.language === "string" ? json.language.toLowerCase() : undefined;
  const language = name === undefined ? undefined : name.length === 2 ? name : ISO[name];
  return language ? { cues, language } : { cues };
}

/** Whisper позначає музику й тишу: висока ймовірність «без мовлення» при низькій упевненості в словах. */
function likelyNoise(s: Record<string, unknown>): boolean {
  const num = (v: unknown, d: number) => (typeof v === "number" ? v : d);
  const noSpeech = num(s.no_speech_prob, 0);
  const logprob = num(s.avg_logprob, 0);
  const compression = num(s.compression_ratio, 1);
  return (noSpeech > 0.6 && logprob < -0.5) || noSpeech > 0.9 || compression > 2.6;
}
