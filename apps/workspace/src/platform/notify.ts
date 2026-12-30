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
  /** Задача таймера: її сповіщення без «Почати» й без дзвінка про початок. */
  taskId?: string | null;
  /** Задачу вже закрито, а таймер іде далі: такий таймер не показує вікно з планом (W8k). */
  taskDone?: boolean;
}

/** Задача на свій час у розкладі шторки (W8f). */
export interface DaySlot {
  taskId: string;
  /** Epoch мс початку; null — задача без часу (немає шаблону дня), час не вигадується. */
  start: number | null;
  end: number | null;
  /** «18:45» — час поставив власник; «≈20:45» — порахував планувальник. */
  time: string | null;
  /** Назва задачі. */
  name: string;
  /** Другий рядок: «до 19:15 · Проєкт · P1». */
  text: string;
  /** З якого моменту дня її видно тихо («Далі о …»). */
  from: number;
  /** Кінець місцевого дня: після нього не показується. */
  until: number;
  /** До якого моменту доречна підказка «не почав»; null — блок без підказок. */
  nudgeUntil: number | null;
}

export interface MorningNote {
  date: string;
  at: number;
  title: string;
  text: string;
}

/**
 * «Час скласти план на завтра» увечері дня `date`. Рядки складає шторка: виконане з неї
 * зникає зі списків, хоч застосунок і закритий.
 */
export interface EveningNote {
  date: string;
  at: number;
  title: string;
  sections: EveningSection[];
}

export interface EveningSection {
  /** Коротко для згорнутого сповіщення: «на завтра {n}». */
  short: string;
  /** Початок рядка в розгорнутому: «На завтра». */
  label: string;
  /** Рядок, коли задач немає; порожній — рядка немає. */
  empty: string;
  items: { taskId: string; name: string }[];
}

/** Розклад шторки на кілька днів: Kotlin показує з нього рівно одну задачу. */
export interface DayNote {
  timeZone: string;
  /** Кінець останнього дня розкладу; далі він застарілий, і вікно з планом не з'являється (W8k). */
  until: number;
  /** Показувати поточну задачу (вимкнено — лише ранковий план). */
  tasks: boolean;
  /** Пауза перед «не почав» і між підказками; 0 — підказки вимкнено. */
  nudgeGapMs: number;
  quiet: { from: number; to: number }[];
  slots: DaySlot[];
  mornings: MorningNote[];
  /** Вечірні плани; немає — розклад від старішої версії. */
  evenings?: EveningNote[];
  /** Дата останнього вечірнього плану, вже відкритого в застосунку: про нього не дзвонити. */
  eveningSeen?: string;
  /** Виконане за день, що закінчується в `until`: рядки «✓» у вікні з планом (W8k). */
  done?: { taskId: string; name: string; until: number }[];
}

/** «Чим я зайнятий» у шторці: стан до `until` (epoch мс); минулий теж лишається. */
export interface CheckinNote {
  kind: "working" | "rest" | "dnd";
  /** «Працюю над…» */
  text: string | null;
  /** Коли почався. */
  at: number;
  until: number;
}

/** Відкрите питання агента з кнопками-відповідями. */
export interface QuestionNote {
  id: string;
  text: string;
  /** Порожньо — відповісти можна лише в застосунку (кілька варіантів чи їх більше трьох). */
  options: { id: string; label: string }[];
  /** Чи є місце для «Інше…» з полем вводу. */
  other: boolean;
  /** Epoch мс; після цього сповіщення зникає. */
  expiresAt: number | null;
}

export interface AgentNote {
  threadId: string;
  title: string;
  messages: { text: string; user: boolean; at: number }[];
  question: QuestionNote | null;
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

export interface WidgetData {
  title: string;
  now: string;
  empty: string;
  items: { startMs: number; endMs: number; block: boolean; when: string; title: string }[];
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
  /** Замінити розклад дня; `visible` — застосунок на екрані, тож нічого не дзвонить. */
  schedule(day: DayNote | null, visible: boolean): Promise<void>;
  agentReply(note: AgentNote): Promise<void>;
  quick(enabled: boolean): Promise<void>;
  /** Стан «Чим я зайнятий»; `buttons` — постійне сповіщення з кнопками, коли стану немає. */
  checkin(checkin: CheckinNote | null, buttons: boolean): Promise<void>;
  reminders(items: ReminderNote[]): Promise<void>;
  /** Дані віджета на головному екрані («Далі за розпорядком»). */
  widget(data: WidgetData): Promise<void>;
  /** Попросити лаунчер додати віджет на головний екран; `false` — лаунчер цього не вміє. */
  widgetPin(): Promise<boolean>;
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
    schedule: (day, visible) => call<void>("schedule", { day, visible }),
    agentReply: (note) => call<void>("agent_reply", { ...note }),
    quick: (enabled) => call<void>("quick", { enabled }),
    checkin: (checkin, buttons) => call<void>("checkin", { checkin, buttons }),
    reminders: (items) => call<void>("reminders", { items }),
    widget: (data) => call<void>("widget", { data }),
    widgetPin: async () => (await call<{ asked: boolean }>("widget_pin")).asked,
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
    schedule: async (day, visible) => record("schedule", day, visible),
    agentReply: async (a) => record("agentReply", a),
    quick: async (e) => record("quick", e),
    checkin: async (c, b) => record("checkin", c, b),
    reminders: async (items) => record("reminders", items),
    widget: async (data) => record("widget", data),
    widgetPin: async () => {
      record("widgetPin");
      return true;
    },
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
