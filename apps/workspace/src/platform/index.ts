import type { PersistedSql } from "./sqlPersist";

export interface OpenedSql extends PersistedSql {
  /** База відкрита лише для читання (уже відкрита в іншій вкладці). */
  readOnly: boolean;
}

/**
 * Усе, що Workspace бере від хоста. Поки є лише браузерний `mock.ts` (sql.js + IndexedDB,
 * демо-дані); Tauri-адаптер (SQLite через Rust, сповіщення-нагадування) — W6.
 * Екрани не знають, котрий.
 */
export interface WorkspacePlatform {
  /** Демо-база в браузері (а не справжня на пристрої). */
  readonly mock: boolean;
  /** Префікс нового `device_id`: `web`, `pc`, `android`. */
  readonly deviceKind: string;
  /** Відкрити SQLite. Помилка читання збереженої бази — виняток (не нова порожня база). */
  openSql(): Promise<OpenedSql>;
}

let current: Promise<WorkspacePlatform> | null = null;

export function getPlatform(): Promise<WorkspacePlatform> {
  // Динамічний імпорт: sql.js не потрапляє в шлях запуску майбутнього Tauri-адаптера.
  current ??= import("./mock").then((m) => m.mockPlatform);
  return current;
}
