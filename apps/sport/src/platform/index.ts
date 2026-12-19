import type { PersistedSql } from "./sqlPersist";

export interface OpenedSql extends PersistedSql {
  /** База відкрита лише для читання (уже відкрита в іншій вкладці). */
  readOnly: boolean;
}

/**
 * Сигнал кінця відпочинку. У браузері — вібрація (якщо є) і короткий тон Web Audio;
 * у Tauri (S10) — локальне сповіщення `lifeos-notify`, що спрацює й з вимкненим екраном.
 */
export interface RestAlarmHost {
  /** Запланувати сигнал на момент `atMs` (мс UTC); повторний виклик замінює попередній. */
  schedule(atMs: number, opts: { sound: boolean; vibrate: boolean }): void;
  cancel(): void;
}

/**
 * Усе, що Sport бере від хоста. Поки є лише браузерна реалізація (`mock.ts`: sql.js +
 * IndexedDB, демо-дані); Tauri-адаптер (SQLite через Rust-команди) зʼявиться в S10 з тим самим
 * інтерфейсом — екрани не знають, котрий.
 */
export interface SportPlatform {
  /** Демо-база в браузері (а не справжня на пристрої). */
  readonly mock: boolean;
  /** Префікс нового `device_id`: `web`, `pc`, `android`. */
  readonly deviceKind: string;
  /** Відкрити SQLite. Помилка читання збереженої бази — виняток (не нова порожня база). */
  openSql(): Promise<OpenedSql>;
  /** Сигнал кінця відпочинку. */
  readonly restAlarm: RestAlarmHost;
}

let current: Promise<SportPlatform> | null = null;

export function getPlatform(): Promise<SportPlatform> {
  // Динамічний імпорт: sql.js і IndexedDB не потраплятимуть у шлях запуску Tauri.
  current ??= import("./mock").then((m) => m.mockPlatform);
  return current;
}
