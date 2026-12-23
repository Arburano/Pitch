import { DATE_RE, TIME_RE } from "@study/workspace-module";

/**
 * Налаштування шторки (W7) — лише цей пристрій, `localStorage` (не секрет).
 * Поточна задача, ранковий план і підказки — увімкнено, «Швидкий запис» і «Ховати текст на заблокованому екрані» — вимкнено.
 */
export interface NotifyPrefs {
  /** Поточна задача — одне сповіщення з її часом (W8f; до того — підсумок `today`). */
  task: boolean;
  /** Ранковий план: «План на день: 5 задач». */
  morning: boolean;
  /** Вечірній план: Іскра пише, що час скласти план на завтра (і на ПК, без шторки). */
  evening: boolean;
  /** О котрій, HH:MM місцевого часу: копія спільного `ws.settings` (його тримає `EveningPoster`). */
  eveningTime: string;
  /** Дата останнього відкритого вечірнього плану: сповіщення про нього вже зайве. */
  eveningSeen: string;
  /** Підказки «Ще не почато». */
  nudges: boolean;
  /** Постійне сповіщення «Швидкий запис» (нотатка / задача / агент). */
  quick: boolean;
  /** Кнопки «Чим я зайнятий» у шторці постійно (активний стан видно завжди). */
  checkin: boolean;
  /** Ховати текст сповіщень на заблокованому екрані. */
  hidePrivate: boolean;
  /** Дозвіл уже питали при першому старті таймера (вдруге — лише кнопкою в налаштуваннях). */
  askedOnTimer: boolean;
}

export const NOTIFY_PREFS_KEY = "workspace.notify.prefs";

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = {
  task: true,
  morning: true,
  evening: true,
  eveningTime: "21:30",
  eveningSeen: "",
  nudges: true,
  quick: false,
  checkin: false,
  hidePrivate: false,
  askedOnTimer: false,
};

type Flag = {
  [K in keyof NotifyPrefs]: NotifyPrefs[K] extends boolean ? K : never;
}[keyof NotifyPrefs];
type Store = Pick<Storage, "getItem" | "setItem">;

/** Битий або чужий JSON → типові значення для відсутніх полів. */
export function parsePrefs(raw: string | null): NotifyPrefs {
  try {
    const v: unknown = JSON.parse(raw ?? "{}");
    if (typeof v !== "object" || v === null) return { ...DEFAULT_NOTIFY_PREFS };
    const o = v as Record<string, unknown>;
    const bool = (k: Flag) => (typeof o[k] === "boolean" ? o[k] : DEFAULT_NOTIFY_PREFS[k]);
    const text = (k: "eveningTime" | "eveningSeen", re: RegExp) => {
      const v = o[k];
      return typeof v === "string" && re.test(v) ? v : DEFAULT_NOTIFY_PREFS[k];
    };
    return {
      // Хто вимкнув старий підсумок «Сьогодні», не хоче й сповіщення задачі.
      task: typeof o.task === "boolean" ? o.task : o.today !== false,
      morning: bool("morning"),
      evening: bool("evening"),
      eveningTime: text("eveningTime", TIME_RE),
      eveningSeen: text("eveningSeen", DATE_RE),
      nudges: bool("nudges"),
      quick: bool("quick"),
      checkin: bool("checkin"),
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
