/**
 * Шторка сповіщень Android (плагін `plugins/lifeos-notify`, W7). JS-API однаковий скрізь:
 * Android — Kotlin `NotifyPlugin`; ПК — `status().supported === false` (лишаються тости);
 * браузерне демо і тести — `createFakeNotify()`, що лише записує виклики.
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

/** Підписи сповіщень мовою UI (Kotlin має українські запасні). Ключі — `Labels` у Kotlin. */
export type NotifyLabels = Record<string, string>;

export interface NotifyConfig {
  /** «Ховати текст на заблокованому екрані»: VISIBILITY_PRIVATE з публічною версією. */
  hidePrivate: boolean;
  labels: NotifyLabels;
}

/** Таймер у шторці: годинник рахує система з `elapsedMs` на момент `at`. */
export interface TimerNote {
  entryId: string;
  /** «Задача · Проєкт». */
  title: string;
  /** Плановий час помодоро, мс; null — секундомір. */
  plannedMs: number | null;
  elapsedMs: number;
  /** Epoch мс, на який пораховано `elapsedMs`. */
  at: number;
  paused: boolean;
}

export interface TodayNote {
  /** Відкриті задачі: прострочені + на сьогодні. */
  count: number;
  /** До 6 рядків (решта — «ще N»); перший отримує «Виконано». */
  items: { taskId: string; text: string }[];
}

export interface AgentNote {
  threadId: string;
  title: string;
  messages: { text: string; user: boolean; at: number }[];
}

export interface ReminderNote {
  /** Стабільний id спрацювання: `<taskId>:<at>`. */
  id: string;
  taskId: string;
  /** Epoch мс. */
  at: number;
  title: string;
  text: string;
}

/** Що вміє хост сповіщень. Усі методи, крім `status`/`drain`, на ПК відмовляють. */
export interface NotifyHost {
  /** Фейк браузерного демо — сповіщень пристрою немає. */
  readonly fake: boolean;
  status(): Promise<NotifyStatus>;
  requestPermission(): Promise<NotifyStatus>;
  openSettings(kind: "notifications" | "exactAlarms"): Promise<void>;
  configure(config: NotifyConfig): Promise<void>;
  timer(timer: TimerNote | null): Promise<void>;
  today(today: TodayNote | null): Promise<void>;
  agentReply(note: AgentNote): Promise<void>;
  quick(enabled: boolean): Promise<void>;
  reminders(items: ReminderNote[]): Promise<void>;
  /** Сирі рядки черги дій зі шторки (JSON `{id, kind, payload, at}`), старші першими. */
  drain(): Promise<string[]>;
  /** Прибрати застосовані дії з черги. */
  ack(ids: string[]): Promise<void>;
  /** Сигнал «у черзі нова дія» (лише поки процес живий). Повертає відписку. */
  listen(onAction: () => void): Promise<() => void>;
}

type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export interface ChannelLike {
  readonly id: number;
  onmessage: (m: unknown) => void;
}

export interface NotifyCore {
  invoke: InvokeFn;
  newChannel(): ChannelLike;
}

const PLUGIN = "plugin:lifeos-notify";

/** Адаптер плагіна (Tauri). `null` — платформа без шторки (ПК). */
export async function createTauriNotify(core: NotifyCore): Promise<NotifyHost | null> {
  const call = <T>(cmd: string, args?: Record<string, unknown>) =>
    core.invoke<T>(`${PLUGIN}|${cmd}`, args);
  let status: NotifyStatus;
  try {
    status = await call<NotifyStatus>("status");
  } catch (e) {
    console.warn("workspace: notifications plugin unavailable", e);
    return null;
  }
  if (!status.supported) return null;
  return {
    fake: false,
    status: () => call<NotifyStatus>("status"),
    requestPermission: () => call<NotifyStatus>("request_permission"),
    openSettings: (kind) => call<void>("open_settings", { kind }),
    configure: (config) => call<void>("configure", { ...config }),
    timer: (timer) => call<void>("timer", { timer }),
    today: (today) => call<void>("today", { today }),
    agentReply: (note) => call<void>("agent_reply", { ...note }),
    quick: (enabled) => call<void>("quick", { enabled }),
    reminders: (items) => call<void>("reminders", { items }),
    drain: async () => (await call<{ lines: string[] }>("drain")).lines ?? [],
    ack: (ids) => call<void>("ack", { ids }),
    async listen(onAction) {
      const event = "action";
      const channel = core.newChannel();
      channel.onmessage = () => onAction();
      await call("register_listener", { event, handler: channel });
      return () => {
        void call("remove_listener", { event, channelId: channel.id }).catch(() => {});
      };
    },
  };
}

export interface NotifyCall {
  method: string;
  args: unknown[];
}

export interface FakeNotify extends NotifyHost {
  /** Усі виклики по черзі (для тестів і консолі демо). */
  readonly calls: NotifyCall[];
  /** Додати рядок у чергу, наче дію зробили в шторці, і подати сигнал. */
  push(kind: string, payload: Record<string, unknown>, at?: number): string;
  permission: NotifyPermission;
}

/** Фейк для браузерного демо й тестів: записує виклики, черга — у пам'яті. */
export function createFakeNotify(): FakeNotify {
  const calls: NotifyCall[] = [];
  let queue: string[] = [];
  const listeners = new Set<() => void>();
  let n = 0;
  const record = (method: string, ...args: unknown[]) => {
    calls.push({ method, args });
  };
  const fake: FakeNotify = {
    fake: true,
    calls,
    permission: "prompt",
    status: async () => {
      record("status");
      return { supported: true, permission: fake.permission, exactAlarms: true };
    },
    requestPermission: async () => {
      record("requestPermission");
      fake.permission = "granted";
      return { supported: true, permission: fake.permission, exactAlarms: true };
    },
    openSettings: async (kind) => record("openSettings", kind),
    configure: async (c) => record("configure", c),
    timer: async (t) => record("timer", t),
    today: async (t) => record("today", t),
    agentReply: async (a) => record("agentReply", a),
    quick: async (e) => record("quick", e),
    reminders: async (items) => record("reminders", items),
    drain: async () => {
      record("drain");
      return [...queue];
    },
    ack: async (ids) => {
      record("ack", ids);
      const gone = new Set(ids);
      queue = queue.filter((line) => {
        try {
          return !gone.has((JSON.parse(line) as { id?: string }).id ?? "");
        } catch {
          return false;
        }
      });
    },
    listen: async (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    push(kind, payload, at = Date.now()) {
      n += 1;
      const id = `fake-${n}`;
      queue.push(JSON.stringify({ id, kind, payload, at }));
      for (const cb of listeners) cb();
      return id;
    },
  };
  return fake;
}
