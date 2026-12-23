import type { FocusMode } from "@study/workspace-module";

/** `status` плагіна `lifeos-focus`. */
export interface FocusStatus {
  supported: boolean;
  /** «Доступ до історії використання». */
  usage: boolean;
  /** «Поверх інших застосунків». */
  overlay: boolean;
  /** Точні будильники: без них стеження може не початися вчасно із закритим Workspace. */
  exact: boolean;
  /** Служба працює — лише поки йде задача. */
  running: boolean;
  /** Задача, заради якої показується план зараз (режим не враховується). */
  active: FocusActive | null;
}

export interface FocusActive {
  taskId: string;
  title: string;
  byTimer: boolean;
  /** Epoch мс планового кінця; null — поки йде таймер. */
  until: number | null;
}

export interface FocusApp {
  pkg: string;
  label: string;
  /** Вікно не показується ніколи: телефон, SMS, налаштування, головний екран, клавіатура, Workspace. */
  locked: boolean;
  browser: boolean;
}

export interface FocusConfig {
  mode: FocusMode;
  apps: string[];
  /** Тексти вікна з планом мовою UI (ключі — `FocusStore.DEFAULTS` у Kotlin). */
  labels: Record<string, string>;
}

/** Одне натискання «Закрити» у вікні з планом. */
export interface FocusClose {
  /** Epoch мс. */
  at: number;
  pkg: string;
  label: string;
  /** Задача, яка тоді йшла. */
  title: string;
}

export interface FocusStats {
  /** Скільки разів вікно з'явилося над кожним застосунком. */
  shows: { pkg: string; label: string; count: number }[];
  /** За часом, старші першими. */
  closes: FocusClose[];
}

export type FocusSettingsPage = "usage" | "overlay" | "alarms" | "app";

/** План поверх застосунків, що відволікають (Android, W8k). На ПК `status` каже `supported: false`. */
export interface FocusHost {
  status(): Promise<FocusStatus>;
  configure(config: FocusConfig): Promise<void>;
  apps(): Promise<FocusApp[]>;
  openSettings(kind: FocusSettingsPage): Promise<boolean>;
  /** За місцевий день; лише на цьому пристрої. */
  stats(date: string): Promise<FocusStats>;
}

const PLUGIN = "plugin:lifeos-focus";

/** Відмова плагіна — `{ message }` або рядок, а не `Error`. */
function toError(e: unknown): Error {
  if (e instanceof Error) return e;
  const message = (e as { message?: unknown } | null)?.message;
  return new Error(typeof message === "string" ? message : String(e));
}

/** Адаптер плагіна (Tauri). */
export function createTauriFocus(
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>,
): FocusHost {
  const call = <T>(cmd: string, args?: Record<string, unknown>) =>
    invoke<T>(`${PLUGIN}|${cmd}`, args).catch((e: unknown) => {
      throw toError(e);
    });
  return {
    status: () => call<FocusStatus>("status"),
    configure: (config) => call<void>("configure", { ...config }),
    apps: async () => (await call<{ apps: FocusApp[] }>("apps")).apps,
    openSettings: async (kind) =>
      (await call<{ opened: boolean }>("open_settings", { kind })).opened,
    stats: (date) => call<FocusStats>("stats", { date }),
  };
}
