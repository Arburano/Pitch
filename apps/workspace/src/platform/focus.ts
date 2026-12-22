import type { FocusMode } from "@study/workspace-module";

/** `status` плагіна `lifeos-focus`. */
export interface FocusStatus {
  supported: boolean;
  /** Служба ввімкнена в налаштуваннях «Спеціальні можливості». */
  enabled: boolean;
  /** Система її справді запустила. */
  running: boolean;
  /** Через яку задачу застосунки заблоковані зараз (режим не враховується). */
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
  /** Не блокується ніколи: телефон, SMS, налаштування, головний екран, клавіатура, Workspace. */
  locked: boolean;
  browser: boolean;
}

export interface FocusConfig {
  mode: FocusMode;
  apps: string[];
  /** Тексти екрана-заглушки мовою UI (ключі — `FocusStore.DEFAULTS` у Kotlin). */
  labels: Record<string, string>;
}

export interface FocusAttempt {
  pkg: string;
  label: string;
  count: number;
}

/** Блокування застосунків (Android, W8k). На ПК `status` каже `supported: false`. */
export interface FocusHost {
  status(): Promise<FocusStatus>;
  configure(config: FocusConfig): Promise<void>;
  apps(): Promise<FocusApp[]>;
  /** «Спеціальні можливості» або «Про застосунок» (там «Дозволити обмежені налаштування»). */
  openSettings(kind: "accessibility" | "app"): Promise<boolean>;
  /** Скільки спроб зупинено за місцевий день; лише на цьому пристрої. */
  attempts(date: string): Promise<FocusAttempt[]>;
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
    attempts: async (date) => (await call<{ items: FocusAttempt[] }>("stats", { date })).items,
  };
}
