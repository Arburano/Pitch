import type { AppSession } from "@study/workspace-module";

/** `status` плагіна `lifeos-usage`: чи платформа вміє і чи власник надав доступ. */
export interface UsageStatus {
  supported: boolean;
  granted: boolean;
}

/** `fromMs…toMs` — що система справді пам'ятає; рівні — даних немає. */
export interface UsageSessions {
  fromMs: number;
  toMs: number;
  sessions: AppSession[];
}

/** Використання застосунків (Android, W8j). На ПК `status` каже `supported: false`. */
export interface UsageHost {
  status(): Promise<UsageStatus>;
  /** Системний екран «Доступ до даних про використання»; false — відкрити не вдалося. */
  openSettings(): Promise<boolean>;
  sessions(fromMs: number, toMs: number): Promise<UsageSessions>;
}

/** Доступ відкликали між `status` і `sessions`. */
export class UsageNotGrantedError extends Error {
  constructor() {
    super("Usage access is not granted");
    this.name = "UsageNotGrantedError";
  }
}

/** Відмова плагіна — `{ code?, message }` або рядок, а не `Error`. */
function toError(e: unknown): Error {
  if (e instanceof Error) return e;
  if (typeof e === "object" && e !== null) {
    const { code, message } = e as { code?: unknown; message?: unknown };
    if (code === "not_granted") return new UsageNotGrantedError();
    if (typeof message === "string") return new Error(message);
  }
  return new Error(String(e));
}

const PLUGIN = "plugin:lifeos-usage";

/** Адаптер плагіна (Tauri). */
export function createTauriUsage(
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>,
): UsageHost {
  const call = <T>(cmd: string, args?: Record<string, unknown>) =>
    invoke<T>(`${PLUGIN}|${cmd}`, args).catch((e: unknown) => {
      throw toError(e);
    });
  return {
    status: () => call<UsageStatus>("status"),
    openSettings: async () => (await call<{ opened: boolean }>("open_settings")).opened,
    sessions: (fromMs, toMs) => call<UsageSessions>("sessions", { fromMs, toMs }),
  };
}
