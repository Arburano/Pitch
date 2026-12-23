import type { UsageSettingsView } from "@study/workspace-module";
import { type UsageHost, UsageNotGrantedError } from "../platform/usage";

/** Перший імпорт: скільки днів подій просити (система пам'ятає лише кілька). */
export const FIRST_IMPORT_MS = 7 * 86_400_000;

export interface UsageSyncState {
  /** `unknown` — ще не питали; `unsupported` — ПК. */
  access: "unknown" | "unsupported" | "denied" | "granted";
  syncing: boolean;
  /** Остання спроба не вдалася (для екрана). */
  error: string | null;
  /** Зростає після кожного імпорту — звіт перечитується. */
  imports: number;
}

export interface UsageSyncDeps {
  host: UsageHost;
  run<T>(id: string, input?: unknown): Promise<T>;
  now(): number;
  /** false — база відкрита лише для читання (інша вкладка). */
  canWrite: boolean;
}

/**
 * Імпорт використання застосунків: `status` → `sessions` від кінця попереднього імпорту →
 * `ws.usage.import`. Одночасно йде лише один; виклик під час імпорту чекає на нього.
 */
export class UsageSync {
  private state: UsageSyncState = {
    access: "unknown",
    syncing: false,
    error: null,
    imports: 0,
  };
  private running: Promise<void> | null = null;
  private listeners = new Set<() => void>();

  constructor(private readonly deps: UsageSyncDeps) {}

  get = (): UsageSyncState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<UsageSyncState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  sync = (): Promise<void> => {
    this.running ??= this.once().finally(() => {
      this.running = null;
    });
    return this.running;
  };

  /** Системний екран дозволу; false — відкрити не вдалося. */
  openSettings = (): Promise<boolean> => this.deps.host.openSettings();

  private async once(): Promise<void> {
    this.set({ syncing: true });
    try {
      const imported = await this.load();
      this.set({
        syncing: false,
        error: null,
        ...(imported ? { imports: this.state.imports + 1 } : {}),
      });
    } catch (e) {
      if (e instanceof UsageNotGrantedError) {
        this.set({ syncing: false, error: null, access: "denied" });
        return;
      }
      console.warn("workspace: app usage import failed", e);
      this.set({ syncing: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  private async load(): Promise<boolean> {
    const { host, run, now, canWrite } = this.deps;
    const status = await host.status();
    this.set({
      access: !status.supported ? "unsupported" : status.granted ? "granted" : "denied",
    });
    if (!status.supported || !canWrite) return false;
    const { importedToMs } = await run<UsageSettingsView>("ws.usage.settings.get");
    if (!status.granted) {
      // Доступ відкликано: нового немає, але термін зберігання діє й далі.
      if (importedToMs !== null) await this.prune();
      return false;
    }
    const toMs = now();
    const fromMs = Math.min(importedToMs ?? toMs - FIRST_IMPORT_MS, toMs);
    await run("ws.usage.import", await host.sessions(fromMs, toMs));
    return true;
  }

  /** Видалити старіше за термін зберігання, нічого не імпортуючи (порожній діапазон). */
  prune(): Promise<unknown> {
    const at = this.deps.now();
    return this.deps.run("ws.usage.import", { sessions: [], fromMs: at, toMs: at });
  }
}
