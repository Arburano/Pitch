/**
 * Нагадування про підписки в шторці Android — той самий плагін `plugins/lifeos-notify`, що й
 * у Workspace (W7). Finance бере лише частину API: статус і дозвіл, підписи, розклад нагадувань.
 * На ПК `status().supported === false` → адаптера немає (лишається банер у додатку);
 * браузерне демо й тести — `createFakeNotify()`, що лише записує виклики.
 */

export type NotifyPermission =
  | "granted"
  | "denied"
  | "prompt"
  | "prompt-with-rationale"
  | "unsupported";

export interface NotifyStatus {
  supported: boolean;
  permission: NotifyPermission;
  /** Точні будильники дозволені (SCHEDULE_EXACT_ALARM; до Android 12 — завжди). */
  exactAlarms: boolean;
}

export interface NotifyConfig {
  hidePrivate: boolean;
  /** Підписи мовою UI; ключі — `Labels` у Kotlin (`channelReminders`, `done`, `snooze`…). */
  labels: Record<string, string>;
}

/** Одне спрацювання: `id` стабільний (`<taskId>:<at>`), `taskId` — `sub:<id підписки>`. */
export interface ReminderNote {
  id: string;
  taskId: string;
  /** Epoch мс. */
  at: number;
  title: string;
  text: string;
}

export interface FinanceNotify {
  readonly fake: boolean;
  status(): Promise<NotifyStatus>;
  requestPermission(): Promise<NotifyStatus>;
  configure(config: NotifyConfig): Promise<void>;
  /** Замінює весь розклад нагадувань цього застосунку (минулі миті плагін відкидає). */
  reminders(items: ReminderNote[]): Promise<void>;
}

export interface NotifyCore {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

const PLUGIN = "plugin:lifeos-notify";

/** Адаптер плагіна (Tauri). `null` — плагіна немає або платформа без шторки (ПК). */
export async function createTauriNotify(core: NotifyCore): Promise<FinanceNotify | null> {
  const call = <T>(cmd: string, args?: Record<string, unknown>) =>
    core.invoke<T>(`${PLUGIN}|${cmd}`, args);
  let status: NotifyStatus;
  try {
    status = await call<NotifyStatus>("status");
  } catch (e) {
    console.warn("finance: notifications plugin unavailable", e);
    return null;
  }
  if (!status.supported) return null;
  return {
    fake: false,
    status: () => call<NotifyStatus>("status"),
    requestPermission: () => call<NotifyStatus>("request_permission"),
    configure: (config) => call<void>("configure", { ...config }),
    reminders: (items) => call<void>("reminders", { items }),
  };
}

export interface NotifyCall {
  method: string;
  args: unknown[];
}

export interface FakeNotify extends FinanceNotify {
  readonly calls: NotifyCall[];
  permission: NotifyPermission;
}

export function createFakeNotify(): FakeNotify {
  const calls: NotifyCall[] = [];
  const fake: FakeNotify = {
    fake: true,
    calls,
    permission: "prompt",
    status: async () => {
      calls.push({ method: "status", args: [] });
      return { supported: true, permission: fake.permission, exactAlarms: true };
    },
    requestPermission: async () => {
      calls.push({ method: "requestPermission", args: [] });
      fake.permission = "granted";
      return { supported: true, permission: fake.permission, exactAlarms: true };
    },
    configure: async (c) => {
      calls.push({ method: "configure", args: [c] });
    },
    reminders: async (items) => {
      calls.push({ method: "reminders", args: [items] });
    },
  };
  return fake;
}
