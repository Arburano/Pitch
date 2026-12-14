import { CommandError } from "@study/commands";
import { ProviderError, QuotaExceeded } from "@study/providers";
import { cleanText } from "./safety";
import type { AgentLanguage } from "./types";

export type AgentErrorCode =
  | "missing_key"
  | "invalid_key"
  | "quota"
  | "network"
  | "blocked"
  | "bad_response"
  | "not_found"
  | "invalid"
  | "conflict"
  | "policy"
  | "internal";

/**
 * Типізована помилка агента. `message` — текст для користувача мовою розмови
 * («Додайте ключ Gemini в налаштуваннях»); `retryAt` — для квоти: коли можна повторити.
 */
export class AgentError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
    readonly opts: { retryAt?: Date; threadId?: string; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "AgentError";
  }

  get retryAt(): Date | undefined {
    return this.opts.retryAt;
  }

  get threadId(): string | undefined {
    return this.opts.threadId;
  }
}

const hhmm = (d: Date, timeZone: string | undefined) => {
  try {
    return new Intl.DateTimeFormat("uk-UA", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(timeZone ? { timeZone } : {}),
    }).format(d);
  } catch {
    return d.toISOString().slice(11, 16);
  }
};

const TEXT = {
  uk: {
    missing_key: "Додайте ключ Gemini в налаштуваннях.",
    invalid_key: "Gemini не прийняв ключ. Перевірте його в налаштуваннях.",
    quota: (at: string) =>
      `Ліміт безкоштовної моделі вичерпано. Відповідь чекає, продовжимо о ${at}.`,
    network: "Немає зв'язку з Gemini. Спробуйте пізніше.",
    blocked: "Gemini відмовився відповідати на цей запит.",
    bad_response: "Gemini відповів незрозуміло. Спробуйте ще раз.",
    internal: "Щось пішло не так. Спробуйте ще раз.",
  },
  en: {
    missing_key: "Add a Gemini key in Settings.",
    invalid_key: "Gemini rejected the key. Check it in Settings.",
    quota: (at: string) => `The free model limit is used up. The reply will wait until ${at}.`,
    network: "Cannot reach Gemini. Try again later.",
    blocked: "Gemini refused to answer this request.",
    bad_response: "Gemini sent an unexpected reply. Try again.",
    internal: "Something went wrong. Try again.",
  },
} as const;

/** Журнал налагодження хоста; отримує вже очищений від ключів текст. */
export type DebugLog = (message: string) => void;

/**
 * `ProviderError` (і будь-яка інша помилка) → `AgentError` з текстом для користувача.
 * Невідома помилка → загальний текст і код `internal`; сирий текст — лише в `debug` (без ключів).
 */
export function toAgentError(
  e: unknown,
  language: AgentLanguage,
  timeZone: string | undefined,
  debug?: DebugLog,
): AgentError {
  if (e instanceof AgentError) return e;
  const t = TEXT[language];
  if (e instanceof QuotaExceeded) {
    return new AgentError("quota", t.quota(hhmm(e.retryAt, timeZone)), {
      retryAt: e.retryAt,
      cause: e,
    });
  }
  if (e instanceof ProviderError) {
    switch (e.kind) {
      case "missing_key":
        return new AgentError("missing_key", t.missing_key, { cause: e });
      case "invalid_key":
        return new AgentError("invalid_key", t.invalid_key, { cause: e });
      case "network":
        return new AgentError("network", t.network, { cause: e });
      case "blocked":
        return new AgentError("blocked", t.blocked, { cause: e });
      default:
        return new AgentError("bad_response", t.bad_response, { cause: e });
    }
  }
  if (e instanceof CommandError) {
    return new AgentError(
      e.code === "proposal_decided"
        ? "conflict"
        : e.code === "unknown_proposal"
          ? "not_found"
          : "invalid",
      cleanText(e.message, 500),
      { cause: e },
    );
  }
  const raw = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  debug?.(`agent: ${cleanText(raw, 2000)}`);
  return new AgentError("internal", t.internal, { cause: e });
}
