import { type EnrichReadiness, NO_SPEECH, STEP_CANCELLED, VIDEO_TOO_LARGE } from "@study/inbox";
import type { MessageKey } from "../i18n";

/** Швидкості відтворення відео (як у Flutter-версії). */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** `1x`, `1.25x`. */
export function formatSpeed(speed: number): string {
  return `${speed}x`;
}

/** `1:05`, `1:02:05`; секунди округлюються. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** `content.md` без першого рядка `# назва` (назва показується окремо). */
export function fetchedBody(markdown: string): string {
  const lines = markdown.split("\n");
  if (lines[0]?.startsWith("# ")) lines.shift();
  return lines.join("\n").trim();
}

/** Лише те, що потрібно `missingVideo`: типи `Item`/`MediaFile` сумісні з цим виглядом. */
export interface VideoProbe {
  url?: string | null;
  kind: string;
  media: readonly { role?: string | undefined; isVideo?: boolean }[];
  durationSec?: number | undefined;
}

/** Посилання на відео, а файла відео немає (режим «Не завантажувати», пропуск, старі записи). */
export function missingVideo(item: VideoProbe): boolean {
  if (!item.url) return false;
  // Подкаст чи SoundCloud: звук і є тим, що завантажувалось.
  if (item.media.some((m) => m.role === "video" || m.role === "audio" || m.isVideo === true))
    return false;
  return item.kind === "video" || item.durationSec !== undefined;
}

/** Посилання, з якого не завантажилось нічого: ні тексту (крім назви), ні файлів. */
export function gotNothing(e: {
  url?: string | null;
  fetched: string;
  media: readonly { fetched?: boolean }[];
}): boolean {
  return (
    Boolean(e.url) && fetchedBody(e.fetched) === "" && !e.media.some((m) => m.fetched === true)
  );
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** Прев'ю повторює початок завантаженого тексту — окремо його не показуємо. */
export function previewDuplicatesFetched(preview: string, fetched: string): boolean {
  const p = flat(preview);
  return p !== "" && flat(fetchedBody(fetched)).startsWith(p);
}

/** Довгий текст згортається: понад 600 символів або більше рядків, ніж `lines`. */
export function isLongText(text: string, lines: number): boolean {
  return text.length > 600 || text.split("\n").length > lines;
}

/** Скільки блоків markdown лишити в згорнутому вигляді. */
export function markdownMaxBlocks(lines: number): number {
  return Math.ceil(lines / 2);
}

export type StatusMap = Partial<Record<string, string>>;

export interface Message {
  key: MessageKey;
  params?: Record<string, string | number>;
}

/** Підсумок над кроками: усі `pending` → у черзі, `done`/`skipped` рахуються як зроблені. */
export function stepsSummary(status: StatusMap): Message {
  const steps = SHOWN_STEPS.map((s) => status[s]).filter((s): s is string => s !== undefined);
  if (steps.length === 0) return { key: "item.proc.notStarted" };
  if (steps.every((s) => s === "pending")) return { key: "item.proc.queued" };
  const done = steps.filter((s) => s === "done" || s === "skipped").length;
  return { key: "item.proc.done", params: { done, total: steps.length } };
}

export const SHOWN_STEPS = ["fetch", "transcribe", "enrich"] as const;
export type ShownStep = (typeof SHOWN_STEPS)[number];

export interface StepLine extends Message {
  step: ShownStep;
  /**
   * Кнопка біля рядка: `retry` — повторити крок, `force` — завантажити відео попри налаштування
   * й мобільну мережу, `cancel` — зупинити завантаження.
   */
  action?: { key: MessageKey; kind: "retry" | "force" | "cancel" };
}

export interface StepInput {
  status: StatusMap;
  errors?: Record<string, string>;
  url?: string | null;
  /** Відсотки завантаження; від'ємне — невідомо. */
  progress?: number;
  /** Зараз працює yt-dlp: його можна зупинити. */
  cancellable?: boolean;
  /** Відео чекає Wi-Fi (мобільна мережа, режим «Лише через Wi-Fi»). */
  metered?: boolean;
  readiness?: EnrichReadiness;
  /** `missingVideo(item)`. */
  missingVideo?: boolean;
  /** Завантаження посилання нічого не дало (`gotNothing`). */
  gotNothing?: boolean;
}

const percent = (p: number | undefined) =>
  p !== undefined && p >= 0 ? ` ${Math.round(Math.min(p, 100))}%` : "";

/**
 * Рядки статусу кроків (лише дані). Помилки завантаження — «Download failed» з текстом причини
 * (вхід в Instagram не перенесено).
 */
export function stepLines(input: StepInput): StepLine[] {
  const { status, errors = {} } = input;
  const out: StepLine[] = [];
  const retry = { key: "item.retry", kind: "retry" } as const;
  const cancel = input.cancellable
    ? { action: { key: "item.dl.cancel", kind: "cancel" } as const }
    : {};

  const fetch = status.fetch;
  if (fetch === "running") {
    out.push({
      step: "fetch",
      key: "item.dl.running",
      params: { percent: percent(input.progress) },
      ...cancel,
    });
  } else if (fetch === "pending" && input.url && input.metered) {
    out.push({
      step: "fetch",
      key: "item.dl.waitWifi",
      action: { key: "item.dl.now", kind: "force" },
    });
  } else if (fetch === "pending" && input.url) {
    out.push({ step: "fetch", key: "item.dl.queued" });
  } else if (fetch === "failed" && errors.fetch === STEP_CANCELLED) {
    out.push({ step: "fetch", key: "item.dl.cancelled", action: retry });
  } else if (fetch === "failed") {
    out.push({
      step: "fetch",
      key: "item.dl.failed",
      params: { error: errors.fetch ?? "" },
      action: retry,
    });
  } else if (fetch === "done" || fetch === "skipped") {
    if (input.missingVideo) {
      out.push({
        step: "fetch",
        key: errors.fetch === VIDEO_TOO_LARGE ? "item.dl.tooLarge" : "item.dl.noVideo",
        action: { key: "item.downloadVideo", kind: "force" },
      });
    } else if (input.gotNothing) {
      out.push({
        step: "fetch",
        key: "item.dl.nothing",
        action: { key: "item.downloadAgain", kind: "retry" },
      });
    }
  }

  const tr = status.transcribe;
  if (tr === "running") {
    out.push({
      step: "transcribe",
      key: "item.tr.running",
      params: { percent: percent(input.progress) },
      ...cancel,
    });
  } else if (tr === "waiting_quota") {
    out.push({ step: "transcribe", key: "item.tr.quota" });
  } else if (tr === "failed" && errors.transcribe === STEP_CANCELLED) {
    out.push({ step: "transcribe", key: "item.tr.cancelled", action: retry });
  } else if (tr === "failed") {
    out.push({
      step: "transcribe",
      key: "item.tr.failed",
      params: { error: errors.transcribe ?? "" },
      action: retry,
    });
  } else if (tr === "skipped") {
    const e = errors.transcribe ?? "";
    if (/key/i.test(e)) out.push({ step: "transcribe", key: "item.tr.noKey" });
    else if (/speech/i.test(e)) out.push({ step: "transcribe", key: "item.tr.noSpeech" });
  }

  const en = status.enrich;
  if (en === "failed") {
    out.push({
      step: "enrich",
      key: "item.ai.failed",
      params: { error: errors.enrich ?? "" },
      action: retry,
    });
  } else if (en === "waiting_quota") {
    out.push({ step: "enrich", key: "item.ai.quota" });
  } else if (en === "skipped") {
    out.push({
      step: "enrich",
      key: errors.enrich === NO_SPEECH ? "item.ai.noSpeech" : "item.ai.localOnly",
    });
  } else if (en === "pending") {
    const key = readinessKey(input.readiness);
    if (key) out.push({ step: "enrich", key });
  }
  return out;
}

function readinessKey(r: EnrichReadiness | undefined): MessageKey | null {
  switch (r) {
    case "waiting_for_download":
      return "item.ai.waitDownload";
    case "waiting_for_transcript":
      return "item.ai.waitTranscript";
    case "needs_content":
      return "item.ai.nothing";
    case "no_speech":
      return "item.ai.noSpeech";
    default:
      return null;
  }
}

/** Шар `translation.json` (лише потрібні поля). */
export interface TranslationLayer {
  from: string;
  to: string;
  title: string;
  summary: string;
  keyPoints: string[];
  text: string;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** Шар перекладу для поточної цільової мови; інакше (немає шару, інша мова) — `null`. */
export function parseTranslation(json: unknown, target: string): TranslationLayer | null {
  if (typeof json !== "object" || json === null) return null;
  const o = json as Record<string, unknown>;
  if (o.to !== target) return null;
  return {
    from: text(o.from),
    to: target,
    title: text(o.title),
    summary: text(o.summary),
    keyPoints: Array.isArray(o.keyPoints) ? o.keyPoints.filter((p) => typeof p === "string") : [],
    text: text(o.text),
  };
}

/** Переклад показується одразу, якщо мова запису відома й не входить у «Мови без перекладу». */
export function translationByDefault(language: string, keep: readonly string[]): boolean {
  const l = language.trim().toLowerCase();
  return l !== "" && !keep.some((k) => k.toLowerCase() === l);
}

/** Тема-пропозиція AI для чипа. */
export interface TopicSuggestion {
  id: string;
  name: string;
}

export const SUGGESTIONS_MAX = 3;

/**
 * Пропозиції для запису з `classify = needs_review`: до 3 відомих відкритих тем за спаданням
 * імовірності; `__new__`, невідомі, архівні й уже поставлені теми не показуються.
 */
export function topicSuggestions(
  item: {
    status: { classify?: string | undefined };
    json: Record<string, unknown>;
    projectIds: readonly string[];
  },
  projects: readonly { id: string; name: string; archived?: boolean }[],
): TopicSuggestion[] {
  if (item.status.classify !== "needs_review") return [];
  const raw = Array.isArray(item.json.candidates) ? item.json.candidates : [];
  const ranked = raw
    .filter(
      (c): c is { id: string; p: number } =>
        typeof c === "object" && c !== null && typeof (c as { id?: unknown }).id === "string",
    )
    .map((c) => ({ id: c.id, p: typeof c.p === "number" ? c.p : 0 }))
    .sort((a, b) => b.p - a.p);
  const out: TopicSuggestion[] = [];
  for (const c of ranked) {
    const p = projects.find((x) => x.id === c.id);
    if (!p || p.archived || item.projectIds.includes(c.id)) continue;
    if (out.some((o) => o.id === c.id)) continue;
    out.push({ id: p.id, name: p.name });
    if (out.length === SUGGESTIONS_MAX) break;
  }
  return out;
}

/** Нові `projects` після прийняття пропозиції: вибрана тема головна, чужі `by:user` лишаються. */
export function acceptedProjects(current: unknown, topicId: string): Record<string, unknown>[] {
  const kept = (Array.isArray(current) ? current : []).filter(
    (p): p is Record<string, unknown> =>
      typeof p === "object" && p !== null && (p as { by?: unknown }).by === "user",
  );
  return [
    { id: topicId, primary: true, by: "user" },
    ...kept.filter((p) => p.id !== topicId).map((p) => ({ ...p, primary: false })),
  ];
}
