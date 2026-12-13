import type { PersistedSql } from "./sqlPersist";

export interface OpenedSql extends PersistedSql {
  /** База відкрита лише для читання (уже відкрита в іншій вкладці). */
  readOnly: boolean;
}

/**
 * Усе, що Finance бере від хоста. Зараз лише браузерний mock (sql.js + IndexedDB);
 * Tauri-адаптер (`tauri.ts`, SQLite через Rust-команди) додасть F5 — екрани не зміняться.
 */
export interface FinancePlatform {
  /** Демо-база в браузері (а не справжня на пристрої). */
  readonly mock: boolean;
  /** Префікс нового `device_id`: `web`, `pc`, `android`. */
  readonly deviceKind: string;
  /** Відкрити SQLite. Помилка читання збереженої бази — виняток (не нова порожня база). */
  openSql(): Promise<OpenedSql>;
}

let current: Promise<FinancePlatform> | null = null;

export function getPlatform(): Promise<FinancePlatform> {
  current ??= import("./mock").then((m) => m.mockPlatform);
  return current;
}
