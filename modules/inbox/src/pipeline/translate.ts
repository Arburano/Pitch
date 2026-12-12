import {
  BadResponse,
  InvalidKey,
  type Llm,
  MissingKey,
  NetworkError,
  QuotaExceeded,
} from "@study/providers";
import type { ItemEntry, Vault } from "@study/vault";
import { fetchedBody } from "./enrich";

export interface TranslatePrefs {
  /** Мови, які не перекладаємо (ISO 639-1). */
  keep: string[];
  /** Цільова мова. */
  to: "uk" | "en";
}

export const DEFAULT_TRANSLATE_PREFS: TranslatePrefs = { keep: ["uk", "en", "ru"], to: "uk" };
export const TRANSLATE_MAX_CHARS = 12_000;
export const TRANSLATION_LAYER = "translation.json";

export type TranslateOutcome =
  | { kind: "done"; translated: number }
  | { kind: "waiting_quota"; retryAt: Date; translated: number }
  | { kind: "needs_key"; translated: number }
  | { kind: "key_rejected"; translated: number; message: string }
  | { kind: "offline"; translated: number; message: string };

export const TRANSLATE_SYSTEM = `You translate saved content faithfully into the target language.
- Keep names, numbers, links, hashtags and markdown formatting unchanged.
- Do not summarise, shorten, explain or add anything.
- Translate title, summary, keyPoints and text; keep keyPoints in the same order.
- If a field is empty, return it empty.`;

export const TRANSLATE_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    summary: { type: "STRING" },
    keyPoints: { type: "ARRAY", items: { type: "STRING" } },
    text: { type: "STRING" },
  },
  required: ["title", "summary", "keyPoints", "text"],
  propertyOrdering: ["title", "summary", "keyPoints", "text"],
};

const aiOf = (entry: ItemEntry): Record<string, unknown> =>
  (entry.item.json.ai as Record<string, unknown> | undefined) ?? {};

const strOf = (v: unknown): string => (typeof v === "string" ? v : "");

/** Мова запису з шару `ai`, нижній регістр; порожньо, якщо невідома. */
export function sourceLanguage(entry: ItemEntry): string {
  return strOf(aiOf(entry).language).trim().toLowerCase();
}

/** Текст для перекладу: `content.md` без заголовка, інакше сирий текст; до 12 000 символів. */
export function translationText(entry: ItemEntry): string {
  const body = fetchedBody(entry.fetched);
  const t = (body !== "" ? body : entry.text).trim();
  return t.length > TRANSLATE_MAX_CHARS ? t.slice(0, TRANSLATE_MAX_CHARS) : t;
}

/** Чи треба перекладати запис (приватність перевіряє `translatePending`). */
export function needsTranslation(
  entry: ItemEntry,
  layer: Record<string, unknown> | null,
  prefs: TranslatePrefs,
): boolean {
  const lang = sourceLanguage(entry);
  if (lang === "") return false;
  if (prefs.keep.map((k) => k.toLowerCase()).includes(lang)) return false;
  if (layer !== null && layer.to === prefs.to) return false;
  const ai = aiOf(entry);
  return strOf(ai.title) !== "" || translationText(entry) !== "";
}

function translationPrompt(entry: ItemEntry, to: string): string {
  const ai = aiOf(entry);
  const points = Array.isArray(ai.keyPoints)
    ? ai.keyPoints.filter((p) => typeof p === "string")
    : [];
  return `${[
    `Target language: ${to}`,
    `Source language: ${sourceLanguage(entry)}`,
    "Title:",
    strOf(ai.title) || strOf(entry.item.aiTitle),
    "Summary:",
    strOf(ai.summary),
    "Key points (JSON array):",
    JSON.stringify(points),
    "Text:",
    '"""',
    translationText(entry),
    '"""',
  ].join("\n")}\n`;
}

const clean = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Шар `translation.json` для запису; кидає `ProviderError` моделі. */
export async function translateEntry(
  llm: Llm,
  entry: ItemEntry,
  to: "uk" | "en",
  now: Date = new Date(),
): Promise<Record<string, unknown>> {
  const out = await llm.generateJson({
    system: TRANSLATE_SYSTEM,
    prompt: translationPrompt(entry, to),
    schema: TRANSLATE_SCHEMA,
  });
  const title = clean(out.title);
  const text = clean(out.text);
  if (title === "" && text === "") throw new BadResponse("Model returned no translation");
  return {
    schemaVersion: 1,
    from: sourceLanguage(entry),
    to,
    title,
    summary: clean(out.summary),
    keyPoints: (Array.isArray(out.keyPoints) ? out.keyPoints : [])
      .map(clean)
      .filter((p) => p !== ""),
    text,
    model: llm.model,
    translatedAt: now.toISOString(),
  };
}

/** Перекладає записи, що чекають, найновіші першими; зупиняється на квоті, ключі чи мережі. */
export async function translatePending(opts: {
  vault: Vault;
  llm: Llm;
  prefs: TranslatePrefs;
  clock?: () => Date;
}): Promise<TranslateOutcome> {
  const { vault, llm, prefs } = opts;
  const clock = opts.clock ?? (() => new Date());
  const localOnly = new Set(
    (await vault.listProjects()).filter((p) => p.localOnly).map((p) => p.id),
  );
  let translated = 0;
  for (const entry of await vault.listItems()) {
    if (entry.item.projectIds.some((p) => localOnly.has(p))) continue;
    const layer = (await vault.readItemLayer(entry.item.id, TRANSLATION_LAYER)) as Record<
      string,
      unknown
    > | null;
    if (!needsTranslation(entry, layer, prefs)) continue;
    try {
      const json = await translateEntry(llm, entry, prefs.to, clock());
      await vault.writeItemLayer(entry.item.id, TRANSLATION_LAYER, json as never);
      translated++;
    } catch (e) {
      if (e instanceof QuotaExceeded)
        return { kind: "waiting_quota", retryAt: e.retryAt, translated };
      if (e instanceof MissingKey) return { kind: "needs_key", translated };
      if (e instanceof InvalidKey) return { kind: "key_rejected", translated, message: e.message };
      if (e instanceof NetworkError) return { kind: "offline", translated, message: e.message };
      // Поганий запис не блокує решту; наступний прохід спробує знову.
      console.warn(`translate ${entry.item.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { kind: "done", translated };
}
