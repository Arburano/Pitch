import { SYNC_INTERVAL_MS } from "./controller";

/** Після останньої зміни — стільки тиші, і зміни йдуть на сервер. */
export const PUSH_DELAY_MS = 60_000;
/** Повернення в застосунок синхронізує не частіше, ніж раз на стільки. */
export const RESUME_GAP_MS = 5 * 60_000;

/** Що розкладу треба від синхронізації (`SyncController` або власний стан додатка). */
export interface AutoSyncTarget {
  syncNow(): Promise<unknown>;
  refreshPending(): Promise<void>;
  getState(): { syncing: boolean; pending: number };
}

export interface AutoSync {
  /** Локальна зміна: синхронізувати за хвилину тиші, якщо справді є що відправити. */
  changed(): void;
  /** Застосунок знову на екрані. */
  resumed(): void;
  /** З'явилась мережа. */
  online(): void;
  stop(): void;
}

/**
 * Коли синхронізувати (docs/ARCHITECTURE.md, «Розклад»): старт, повернення в застосунок, хвилина
 * після останньої зміни, поява мережі й щогодини. Помилка не повторюється по колу — чекає
 * наступної нагоди.
 */
export function startAutoSync(sync: AutoSyncTarget, now: () => number = Date.now): AutoSync {
  let last = now();
  let push: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const run = () => {
    if (stopped) return;
    last = now();
    void sync.syncNow();
  };
  const schedule = () => {
    clearTimeout(push);
    push = setTimeout(() => {
      // Сеанс уже йде — зміна могла в нього не потрапити.
      if (sync.getState().syncing) schedule();
      else run();
    }, PUSH_DELAY_MS);
  };
  const hourly = setInterval(run, SYNC_INTERVAL_MS);
  run();
  return {
    changed() {
      sync.refreshPending().then(
        () => {
          if (!stopped && sync.getState().pending > 0) schedule();
        },
        (e: unknown) => console.warn("sync: could not count pending changes", e),
      );
    },
    resumed() {
      if (now() - last >= RESUME_GAP_MS) run();
    },
    online: run,
    stop() {
      stopped = true;
      clearTimeout(push);
      clearInterval(hourly);
    },
  };
}
