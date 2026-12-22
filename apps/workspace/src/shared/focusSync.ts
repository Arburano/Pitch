import type { FocusMode, FocusSettings } from "@study/workspace-module";
import type { TFunction } from "../i18n";
import type { FocusApp, FocusAttempt, FocusHost, FocusStatus } from "../platform/focus";

/**
 * `unknown` — ще не питали; `unsupported` — ПК; `disabled` — службу не ввімкнено (або її вимкнула
 * система); `starting` — увімкнено, але ще не запущено; `stuck` — так і не запустилась.
 */
export type FocusService =
  | "unknown"
  | "unsupported"
  | "disabled"
  | "starting"
  | "stuck"
  | "running";

export interface FocusSyncState {
  settings: FocusSettings;
  service: FocusService;
  /** Через яку задачу застосунки заблоковані зараз. */
  active: FocusStatus["active"];
  /** Остання перевірка чи передача налаштувань не вдалася. */
  error: string | null;
}

export interface FocusSyncDeps {
  host: FocusHost;
  run<T>(id: string, input?: unknown): Promise<T>;
  now?(): number;
}

/** Скільки система може запускати ввімкнену службу, перш ніж це проблема. */
export const START_MS = 3_000;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Налаштування блокування (`ws.focus.*`, лише цей пристрій) → плагін, стан служби → екрани.
 * Хто й коли блокує, вирішує Kotlin; тут — лише те, що власник вибрав.
 */
export class FocusSync {
  private state: FocusSyncState = {
    settings: { mode: "off", apps: null },
    service: "unknown",
    active: null,
    error: null,
  };
  private listeners = new Set<() => void>();
  private labels: Record<string, string> = {};
  private loaded = false;
  /** Відколи служба ввімкнена, але не працює. */
  private waitingSince: number | null = null;

  constructor(private readonly deps: FocusSyncDeps) {}

  get = (): FocusSyncState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<FocusSyncState>) {
    const next = { ...this.state, ...patch };
    // Опитування раз на пів хвилини не повинне перемальовувати екрани без змін.
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.state = next;
    for (const fn of this.listeners) fn();
  }

  /** Прочитати налаштування й передати їх плагіну (старт застосунку, зміна мови). */
  start = async (labels: Record<string, string>): Promise<void> => {
    this.labels = labels;
    try {
      const settings = await this.deps.run<FocusSettings>("ws.focus.get");
      this.loaded = true;
      this.set({ settings });
      await this.push();
    } catch (e) {
      console.warn("workspace: app blocking settings were not applied", e);
      this.set({ error: message(e) });
    }
    await this.refresh();
  };

  /** Стан служби й поточна задача; викликається при поверненні з системних налаштувань. */
  refresh = async (): Promise<void> => {
    try {
      const s = await this.deps.host.status();
      this.set({ service: this.serviceOf(s), active: s.active, error: null });
    } catch (e) {
      console.warn("workspace: app blocking status failed", e);
      this.set({ error: message(e) });
    }
  };

  private serviceOf(s: FocusStatus): FocusService {
    if (!s.supported) return "unsupported";
    if (!s.enabled || s.running) {
      this.waitingSince = null;
      return s.enabled ? "running" : "disabled";
    }
    const now = this.deps.now?.() ?? Date.now();
    this.waitingSince ??= now;
    return now - this.waitingSince >= START_MS ? "stuck" : "starting";
  }

  /** Зберегти вибір власника; помилка — виняток (екран її покаже), плагін лишається як був. */
  save = async (patch: { mode?: FocusMode; apps?: string[] }): Promise<void> => {
    const settings = await this.deps.run<FocusSettings>("ws.focus.set", patch);
    this.loaded = true;
    this.set({ settings });
    await this.push();
    await this.refresh();
  };

  private async push(): Promise<void> {
    if (!this.loaded) return;
    const { mode, apps } = this.state.settings;
    await this.deps.host.configure({ mode, apps: apps ?? [], labels: this.labels });
  }

  apps = (): Promise<FocusApp[]> => this.deps.host.apps();
  openSettings = (kind: "accessibility" | "app"): Promise<boolean> =>
    this.deps.host.openSettings(kind);
  attempts = (date: string): Promise<FocusAttempt[]> => this.deps.host.attempts(date);
}

/** Чи справді щось блокується чи нагадується (режим увімкнено й список підтверджено). */
export const isBlocking = (s: FocusSettings): boolean =>
  s.mode !== "off" && (s.apps?.length ?? 0) > 0;

/** Тексти екрана-заглушки мовою UI. */
export function focusLabels(t: TFunction): Record<string, string> {
  return {
    blocked: t("block.stub.blocked"),
    now: t("block.stub.now"),
    nowTimer: t("block.stub.nowTimer"),
    openTask: t("block.stub.openTask"),
    home: t("block.stub.home"),
    extra: t("block.stub.extra"),
    off: t("block.stub.off"),
    offAsk: t("block.stub.offAsk"),
    offYes: t("block.stub.offYes"),
    offNo: t("block.stub.offNo"),
    channel: t("block.stub.channel"),
    remindTitle: t("block.stub.remindTitle"),
    remindOpened: t("block.stub.remindOpened"),
    privateText: t("block.stub.private"),
  };
}
