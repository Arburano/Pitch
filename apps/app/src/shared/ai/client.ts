import { RateLimiter } from "@study/core";
import { readAiCache, writeAiCache } from "@study/db";
import { ProviderError, type ProviderErrorKind } from "@study/providers/errors";
import { fetchClient } from "@study/providers/http";
import { GEMINI_MODELS, GeminiLlm, geminiLimits } from "@study/providers/llm";
import { GROQ_LIMIT, GroqTranscriber } from "@study/providers/transcriber";
import { platform } from "../../platform";
import { getLocalStore } from "../data/localStore";
import { getServiceKey } from "../services/keys";

/**
 * Gemini і Groq на безкоштовному рівні: лише коли людина натиснула кнопку, лише зі своїм ключем,
 * через лімітер. Лічильники доби — у localStorage (не секрет, лише цей пристрій).
 */
const counters = {
  read: (key: string) => Number(localStorage.getItem(`ai.${key}`) ?? 0) || 0,
  write: (key: string, value: number) => {
    try {
      localStorage.setItem(`ai.${key}`, String(value));
    } catch {
      // Сховище заповнене — лічильник лише не переживе перезапуск.
    }
  },
};
const limiter = new RateLimiter(
  { ...geminiLimits(), "groq.whisper-large-v3-turbo": GROQ_LIMIT },
  counters,
);
const http = fetchClient((url, init) => platform.fetch(url, init));

export interface AskOptions {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  /** lite — короткі переклади (1000 на добу), flash — розбір тексту (250 на добу). */
  model?: "lite" | "flash";
}

async function cacheKey(o: AskOptions): Promise<string> {
  const data = new TextEncoder().encode(
    JSON.stringify([o.model ?? "lite", o.system, o.prompt, o.schema]),
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Збережена відповідь на це саме питання; null — ще не питали. */
export async function cachedGemini(o: AskOptions): Promise<Record<string, unknown> | null> {
  const { db } = await getLocalStore();
  const cached = await readAiCache(db, await cacheKey(o));
  return cached ? (JSON.parse(cached) as Record<string, unknown>) : null;
}

/** Відповідь Gemini за схемою. Те саме питання вдруге береться з кешу пристрою. */
export async function askGemini(o: AskOptions): Promise<Record<string, unknown>> {
  const { db } = await getLocalStore();
  const key = await cacheKey(o);
  const cached = await readAiCache(db, key);
  if (cached) return JSON.parse(cached) as Record<string, unknown>;
  const llm = new GeminiLlm({
    http,
    limiter,
    apiKey: () => getServiceKey("gemini"),
    model: o.model === "flash" ? GEMINI_MODELS.flash : GEMINI_MODELS.flashLite,
  });
  const answer = await llm.generateJson(o);
  await writeAiCache(db, key, JSON.stringify(answer), Date.now());
  return answer;
}

export const groq = new GroqTranscriber({
  http,
  limiter,
  apiKey: () => getServiceKey("groq"),
});

/** Чому не вийшло — ключ повідомлення `ai.errors.*`. */
export function aiErrorKind(e: unknown): ProviderErrorKind {
  return e instanceof ProviderError ? e.kind : "bad_response";
}
