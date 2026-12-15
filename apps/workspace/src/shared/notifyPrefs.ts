/**
 * Налаштування шторки (W7) — лише цей пристрій, `localStorage` (не секрет).
 * «Сьогодні» — увімкнено, «Швидкий запис» і «Ховати текст на заблокованому екрані» — вимкнено.
 */
export interface NotifyPrefs {
  /** Підсумок «Сьогодні: N задач». */
  today: boolean;
  /** Постійне сповіщення «Швидкий запис» (нотатка / задача / агент). */
  quick: boolean;
  /** Ховати текст сповіщень на заблокованому екрані. */
  hidePrivate: boolean;
  /** Дозвіл уже питали при першому старті таймера (вдруге — лише кнопкою в налаштуваннях). */
  askedOnTimer: boolean;
}

export const NOTIFY_PREFS_KEY = "workspace.notify.prefs";

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = {
  today: true,
  quick: false,
  hidePrivate: false,
  askedOnTimer: false,
};

type Store = Pick<Storage, "getItem" | "setItem">;

/** Битий або чужий JSON → типові значення для відсутніх полів. */
export function parsePrefs(raw: string | null): NotifyPrefs {
  try {
    const v: unknown = JSON.parse(raw ?? "{}");
    if (typeof v !== "object" || v === null) return { ...DEFAULT_NOTIFY_PREFS };
    const o = v as Record<string, unknown>;
    const bool = (k: keyof NotifyPrefs) =>
      typeof o[k] === "boolean" ? (o[k] as boolean) : DEFAULT_NOTIFY_PREFS[k];
    return {
      today: bool("today"),
      quick: bool("quick"),
      hidePrivate: bool("hidePrivate"),
      askedOnTimer: bool("askedOnTimer"),
    };
  } catch {
    return { ...DEFAULT_NOTIFY_PREFS };
  }
}

/** Сховище з підпискою (для `useSyncExternalStore`). */
export function createPrefsStore(storage: Store | null) {
  let current = parsePrefs(storage?.getItem(NOTIFY_PREFS_KEY) ?? null);
  const listeners = new Set<() => void>();
  return {
    get: (): NotifyPrefs => current,
    set(patch: Partial<NotifyPrefs>) {
      current = { ...current, ...patch };
      storage?.setItem(NOTIFY_PREFS_KEY, JSON.stringify(current));
      for (const l of listeners) l();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

export const notifyPrefs = createPrefsStore(globalThis.localStorage ?? null);
