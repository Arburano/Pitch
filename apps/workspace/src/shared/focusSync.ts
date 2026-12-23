import type { FocusMode, FocusSettings } from "@study/workspace-module";
import type { TFunction } from "../i18n";
import type {
  FocusApp,
  FocusHost,
  FocusSettingsPage,
  FocusStats,
  FocusStatus,
} from "../platform/focus";

/**
 * `unknown` — ще не питали; `unsupported` — ПК; `denied` — бракує дозволів; `idle` — усе готово,
 * але задачі зараз немає; `starting` — задача є, служба ще не запущена; `stuck` — так і не
 * запустилась.
 */
export type FocusService =
  | "unknown"
  | "unsupported"
  | "denied"
  | "idle"
  | "starting"
  | "stuck"
  | "running";

export interface FocusSyncState {
  settings: FocusSettings;
  service: FocusService;
  access: { usage: boolean; overlay: boolean; exact: boolean };
  /** Заради якої задачі показується план зараз. */
  active: FocusStatus["active"];
  /** Остання перевірка чи передача налаштувань не вдалася. */
  error: string | null;
}

export interface FocusSyncDeps {
  host: FocusHost;
  run<T>(id: string, input?: unknown): Promise<T>;
  now?(): number;
}

/** Скільки служба може запускатися, перш ніж це проблема. */
export const START_MS = 3_000;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Налаштування вікна з планом (`ws.focus.*`, лише цей пристрій) → плагін, стан служби → екрани.
 * Коли показати вікно, вирішує Kotlin; тут — лише те, що власник вибрав.
 */
export class FocusSync {
  private state: FocusSyncState = {
    settings: { mode: "off", apps: null },
    service: "unknown",
    access: { usage: false, overlay: false, exact: false },
    active: null,
    error: null,
  };
  private listeners = new Set<() => void>();
  private labels: Record<string, string> = {};
  private loaded = false;
  /** Відколи служба мала б працювати, але не працює. */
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
      console.warn("workspace: plan window settings were not applied", e);
      this.set({ error: message(e) });
    }
    await this.refresh();
  };

  /** Стан служби й поточна задача; викликається при поверненні з системних налаштувань. */
  refresh = async (): Promise<void> => {
    try {
      const s = await this.deps.host.status();
      const access = { usage: s.usage, overlay: s.overlay, exact: s.exact };
      this.set({ service: this.serviceOf(s), access, active: s.active, error: null });
    } catch (e) {
      console.warn("workspace: plan window status failed", e);
      this.set({ error: message(e) });
    }
  };

  private serviceOf(s: FocusStatus): FocusService {
    if (!s.supported) return "unsupported";
    const { settings } = this.state;
    const ready = s.usage && (s.overlay || settings.mode === "remind");
    if (!ready || !s.active || !isOn(settings) || s.running) {
      this.waitingSince = null;
      if (!ready) return "denied";
      return s.active && isOn(settings) ? "running" : "idle";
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
  openSettings = (kind: FocusSettingsPage): Promise<boolean> => this.deps.host.openSettings(kind);
  stats = (date: string): Promise<FocusStats> => this.deps.host.stats(date);
}

/** Режим увімкнено й список підтверджено. */
export const isOn = (s: FocusSettings): boolean => s.mode !== "off" && (s.apps?.length ?? 0) > 0;

/** Тексти вікна з планом мовою UI. */
export function focusLabels(t: TFunction): Record<string, string> {
  return {
    opened: t("block.win.opened"),
    now: t("block.win.now"),
    nowTimer: t("block.win.nowTimer"),
    plan: t("block.win.plan"),
    done: t("block.win.done"),
    start: t("block.win.start"),
    openTask: t("block.win.openTask"),
    complete: t("block.win.complete"),
    extra: t("block.win.extra"),
    close: t("block.win.close"),
    channel: t("block.win.channel"),
    remindTitle: t("block.win.remindTitle"),
    privateText: t("block.win.private"),
    watchChannel: t("block.win.watchChannel"),
    watch: t("block.win.watch"),
  };
}
