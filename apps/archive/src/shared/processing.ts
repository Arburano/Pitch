import { type CounterStore, RateLimiter } from "@study/core";
import {
  ClassifyRunner,
  DEFAULT_TRANSLATE_PREFS,
  EnrichRunner,
  FetchRunner,
  GeminiFlashClassifier,
  type PullResult,
  pullTelegram,
  type QueueOutcome,
  retryKey,
  runEnrich,
  StepQueue,
  type StepRunner,
  TelegramInbox,
  TranscribeRunner,
  type TranslateOutcome,
  type TranslatePrefs,
  translatePending,
} from "@study/inbox";
import {
  GEMINI_MODELS,
  GeminiLlm,
  type GeminiModel,
  GROQ_LIMIT,
  GroqTranscriber,
  geminiLimiterKey,
  geminiLimits,
  PageFetcher,
  WEB_SEARCH_LIMITS,
} from "@study/providers";
import type { Project, Vault } from "@study/vault";
import type { ArchivePlatform } from "../platform";

/** Налаштування без секретів — у localStorage цього пристрою (не в `Inbox/`). */
export interface Prefs {
  /** Обробляти нові записи одразу (після запуску й збереження). */
  autoProcess: boolean;
  model: keyof typeof GEMINI_MODELS;
  /** Мови, які не перекладаємо (ISO 639-1). */
  translateKeep: string[];
  /** Цільова мова перекладу. */
  translateTo: TranslatePrefs["to"];
}

const PREFS_KEY = "archive.prefs";
export const DEFAULT_PREFS: Prefs = {
  autoProcess: true,
  model: "flash",
  translateKeep: DEFAULT_TRANSLATE_PREFS.keep,
  translateTo: DEFAULT_TRANSLATE_PREFS.to,
};

export function readPrefs(
  storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage,
): Prefs {
  try {
    const raw = JSON.parse(storage?.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return {
      autoProcess:
        typeof raw.autoProcess === "boolean" ? raw.autoProcess : DEFAULT_PREFS.autoProcess,
      model: raw.model === "flashLite" || raw.model === "flash" ? raw.model : DEFAULT_PREFS.model,
      translateKeep:
        Array.isArray(raw.translateKeep) && raw.translateKeep.every((l) => typeof l === "string")
          ? raw.translateKeep
          : [...DEFAULT_PREFS.translateKeep],
      translateTo:
        raw.translateTo === "uk" || raw.translateTo === "en"
          ? raw.translateTo
          : DEFAULT_PREFS.translateTo,
    };
  } catch {
    return { ...DEFAULT_PREFS, translateKeep: [...DEFAULT_PREFS.translateKeep] };
  }
}

export function writePrefs(
  prefs: Prefs,
  storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage,
) {
  storage?.setItem(PREFS_KEY, JSON.stringify(prefs));
}

/** Лічильники лімітів і повторів — localStorage пристрою (як `counters.json` у CLI). */
export class LocalCounterStore implements CounterStore {
  constructor(
    private readonly prefix: string,
    private readonly storage:
      | Pick<Storage, "getItem" | "setItem" | "removeItem">
      | undefined = globalThis.localStorage,
  ) {}
  read(key: string): number {
    return Number(this.storage?.getItem(this.prefix + key) ?? 0) || 0;
  }
  write(key: string, value: number): void {
    if (value === 0) this.storage?.removeItem(this.prefix + key);
    else this.storage?.setItem(this.prefix + key, String(value));
  }
}

const counters = () => new LocalCounterStore("archive.counters.");
const groqProbe = (http: ArchivePlatform["http"]) =>
  new GroqTranscriber({ http, apiKey: async () => null, limiter: new RateLimiter({}) });

/** Один лімітер на Gemini і Groq: ключ Groq залежить від моделі, тому береться в транскрайбера. */
function limiterFor(http: ArchivePlatform["http"]): RateLimiter {
  return new RateLimiter(
    { ...geminiLimits(), [groqProbe(http).limiterKey]: GROQ_LIMIT },
    counters(),
  );
}
export const geminiLimiter = () => new RateLimiter(geminiLimits(), counters());

/** Один лімітер на сеанс для Gemini і веб-пошуків дошуку/факт-чеку (лічильники — у localStorage). */
let researchLimiterCache: RateLimiter | null = null;
export function researchLimiter(): RateLimiter {
  researchLimiterCache ??= new RateLimiter({ ...geminiLimits(), ...WEB_SEARCH_LIMITS }, counters());
  return researchLimiterCache;
}

export const modelOf = (prefs: Prefs): GeminiModel => GEMINI_MODELS[prefs.model];

/** Скільки запитів Gemini вже витрачено сьогодні для обраної моделі. */
export function geminiUsage(prefs: Prefs): { used: number; limit: number } {
  const m = modelOf(prefs);
  return { used: geminiLimiter().usedToday(geminiLimiterKey(m)), limit: m.limit.perDay };
}

export function makeLlm(p: ArchivePlatform, prefs: Prefs, limiter: RateLimiter = geminiLimiter()) {
  return new GeminiLlm({
    http: p.http,
    limiter,
    model: modelOf(prefs),
    apiKey: () => p.secrets.get("gemini.key"),
  });
}

/** Черги кроків як у CLI: fetch, transcribe (Groq), enrich, classify (Gemini). Відео з посилань — поки без yt-dlp. */
export function pipeline(p: ArchivePlatform, vault: Vault, prefs: Prefs): StepQueue[] {
  const retries = new LocalCounterStore("archive.retries.");
  const limiter = limiterFor(p.http);
  const llm = makeLlm(p, prefs, limiter);
  const transcriber = new GroqTranscriber({
    http: p.http,
    limiter,
    apiKey: () => p.secrets.get("groq.key"),
  });
  const queue = (runner: StepRunner) => new StepQueue({ vault, retries, runner });
  return [
    queue(new FetchRunner({ vault, fs: p.fs, pages: new PageFetcher(p.http) })),
    queue(
      new TranscribeRunner({
        vault,
        fs: p.fs,
        transcriber,
        hasKey: async () => Boolean(await p.secrets.get("groq.key")),
      }),
    ),
    queue(new EnrichRunner(vault, llm)),
    queue(new ClassifyRunner(vault, new GeminiFlashClassifier(llm))),
  ];
}

/** Підсумок черг за кроком; ключ `translate` — прохід перекладу. */
export type ProcessResult = Partial<Record<string, QueueOutcome | TranslateOutcome>>;

export async function processAll(
  p: ArchivePlatform,
  vault: Vault,
  prefs: Prefs,
): Promise<ProcessResult> {
  await vault.resolveConflicts();
  const out: ProcessResult = {};
  for (const q of pipeline(p, vault, prefs)) out[q.step] = await q.run();
  // Переклад — після черг, якщо вони не зупинились на квоті, ключі чи мережі.
  if (Object.values(out).every((o) => o?.kind === "done")) {
    const llm = makeLlm(p, prefs);
    out.translate = await translatePending({
      vault,
      llm,
      prefs: { keep: prefs.translateKeep, to: prefs.translateTo },
    });
  }
  return out;
}

/** Telegram-бот налаштовано (адреса й ключ є). */
export async function telegramInbox(p: ArchivePlatform): Promise<TelegramInbox | null> {
  const [url, key] = await Promise.all([
    p.secrets.get("telegram.url"),
    p.secrets.get("telegram.key"),
  ]);
  return url && key ? new TelegramInbox({ http: p.http, url, key }) : null;
}

export async function pullFromTelegram(
  p: ArchivePlatform,
  vault: Vault,
): Promise<PullResult | null> {
  const inbox = await telegramInbox(p);
  return inbox ? pullTelegram(inbox, vault, p.fs) : null;
}

/** Адреса веб-застосунку Apps Script: `https://script.google.com/macros/s/<id>/exec`. */
export function isScriptUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const u = new URL(url);
  return (
    u.protocol === "https:" &&
    u.hostname === "script.google.com" &&
    /^\/macros\/s\/[\w-]+\/exec$/.test(u.pathname)
  );
}

/** Головний стан обробки для рядка в налаштуваннях: найважливіша причина зупинки. */
export type ProcessSummary =
  | { kind: "done"; processed: number; translated: number }
  | { kind: "needs_key" }
  | { kind: "key_rejected"; message: string }
  | { kind: "waiting_quota"; until: Date }
  | { kind: "offline"; message: string };

export function summarizeProcess(r: ProcessResult): ProcessSummary {
  const { translate, ...steps } = r;
  const queues = Object.values(steps).filter((o): o is QueueOutcome => o !== undefined);
  const tr = translate && "translated" in translate ? translate : undefined;
  const translated = tr?.translated ?? 0;
  // Зупинка перекладу рахується як зупинка кроку (з тим самим пріоритетом).
  const all: QueueOutcome[] = tr ? [...queues, { ...tr, processed: tr.translated }] : queues;
  const processed = queues.reduce((n, o) => n + o.processed, 0);
  for (const o of all)
    if (o.kind === "key_rejected") return { kind: "key_rejected", message: o.message };
  for (const o of all) if (o.kind === "needs_key") return { kind: "needs_key" };
  for (const o of all) if (o.kind === "offline") return { kind: "offline", message: o.message };
  for (const o of all)
    if (o.kind === "waiting_quota") return { kind: "waiting_quota", until: o.retryAt };
  return { kind: "done", processed, translated };
}

/** Скинути лічильник автоповторів кроку (ручне «Повторити» починає спроби заново). */
export function resetRetries(
  step: string,
  id: string,
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">,
): void {
  new LocalCounterStore("archive.retries.", storage ?? globalThis.localStorage).write(
    retryKey(step, id),
    0,
  );
}

/** Запис у приватній (local-only) темі: у AI не йде нічого. */
export function inPrivateTopic(
  projectIds: readonly string[],
  projects: readonly Project[],
): boolean {
  const local = new Set(projects.filter((p) => p.localOnly).map((p) => p.id));
  return projectIds.some((id) => local.has(id));
}

/** «Підсумувати» для запису в приватній темі. */
export class PrivateItem extends Error {
  constructor() {
    super("Item is in a private topic");
  }
}

/** Примусовий `enrich` для одного запису, навіть якщо крок пропущено (беззвучне відео тощо). */
export async function summarizeItem(
  p: ArchivePlatform,
  vault: Vault,
  prefs: Prefs,
  id: string,
): Promise<void> {
  const entry = await vault.readEntry(id);
  if (!entry) throw new Error(`Item ${id} not found`);
  if (inPrivateTopic(entry.item.projectIds, await vault.listProjects())) throw new PrivateItem();
  const ai = await runEnrich(makeLlm(p, prefs), entry);
  await vault.setStep(id, "enrich", "done", { changes: { ai } });
}
