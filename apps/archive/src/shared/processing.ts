import { type CounterStore, RateLimiter } from "@study/core";
import {
  EnrichRunner,
  FetchRunner,
  type PullResult,
  pullTelegram,
  type QueueOutcome,
  retryKey,
  runEnrich,
  StepQueue,
  TelegramInbox,
} from "@study/inbox";
import {
  GEMINI_MODELS,
  GeminiLlm,
  type GeminiModel,
  geminiLimiterKey,
  geminiLimits,
  PageFetcher,
} from "@study/providers";
import type { Project, Vault } from "@study/vault";
import type { ArchivePlatform } from "../platform";

/** Налаштування без секретів — у localStorage цього пристрою (не в `Inbox/`). */
export interface Prefs {
  /** Обробляти нові записи одразу (після запуску й збереження). */
  autoProcess: boolean;
  model: keyof typeof GEMINI_MODELS;
}

const PREFS_KEY = "archive.prefs";
export const DEFAULT_PREFS: Prefs = { autoProcess: true, model: "flash" };

export function readPrefs(
  storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage,
): Prefs {
  try {
    const raw = JSON.parse(storage?.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return {
      autoProcess:
        typeof raw.autoProcess === "boolean" ? raw.autoProcess : DEFAULT_PREFS.autoProcess,
      model: raw.model === "flashLite" || raw.model === "flash" ? raw.model : DEFAULT_PREFS.model,
    };
  } catch {
    return DEFAULT_PREFS;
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
export const geminiLimiter = () => new RateLimiter(geminiLimits(), counters());

export const modelOf = (prefs: Prefs): GeminiModel => GEMINI_MODELS[prefs.model];

/** Скільки запитів Gemini вже витрачено сьогодні для обраної моделі. */
export function geminiUsage(prefs: Prefs): { used: number; limit: number } {
  const m = modelOf(prefs);
  return { used: geminiLimiter().usedToday(geminiLimiterKey(m)), limit: m.limit.perDay };
}

function makeLlm(p: ArchivePlatform, prefs: Prefs): GeminiLlm {
  return new GeminiLlm({
    http: p.http,
    limiter: geminiLimiter(),
    model: modelOf(prefs),
    apiKey: () => p.secrets.get("gemini.key"),
  });
}

/** Черги кроків як у CLI: fetch (сторінки), далі enrich (Gemini). Транскрипція — коли перенесемо. */
export function pipeline(p: ArchivePlatform, vault: Vault, prefs: Prefs): StepQueue[] {
  const retries = new LocalCounterStore("archive.retries.");
  const llm = makeLlm(p, prefs);
  return [
    new StepQueue({
      vault,
      retries,
      runner: new FetchRunner({ vault, fs: p.fs, pages: new PageFetcher(p.http) }),
    }),
    new StepQueue({ vault, retries, runner: new EnrichRunner(vault, llm) }),
  ];
}

export type ProcessResult = Partial<Record<string, QueueOutcome>>;

export async function processAll(
  p: ArchivePlatform,
  vault: Vault,
  prefs: Prefs,
): Promise<ProcessResult> {
  await vault.resolveConflicts();
  const out: ProcessResult = {};
  for (const q of pipeline(p, vault, prefs)) out[q.step] = await q.run();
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
  | { kind: "done"; processed: number }
  | { kind: "needs_key" }
  | { kind: "key_rejected"; message: string }
  | { kind: "waiting_quota"; until: Date }
  | { kind: "offline"; message: string };

export function summarizeProcess(r: ProcessResult): ProcessSummary {
  const all = Object.values(r).filter((o): o is QueueOutcome => o !== undefined);
  const processed = all.reduce((n, o) => n + o.processed, 0);
  for (const o of all)
    if (o.kind === "key_rejected") return { kind: "key_rejected", message: o.message };
  for (const o of all) if (o.kind === "needs_key") return { kind: "needs_key" };
  for (const o of all) if (o.kind === "offline") return { kind: "offline", message: o.message };
  for (const o of all)
    if (o.kind === "waiting_quota") return { kind: "waiting_quota", until: o.retryAt };
  return { kind: "done", processed };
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
