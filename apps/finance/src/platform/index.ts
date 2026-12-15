import type { HttpGet, RatesLookup } from "@study/finance-module";
import { isTauri } from "@tauri-apps/api/core";
import type { FinanceNotify } from "./notify";
import type { PersistedSql } from "./sqlPersist";

export interface OpenedSql extends PersistedSql {
  /** База відкрита лише для читання (уже відкрита в іншій вкладці). */
  readOnly: boolean;
}

/**
 * Усе, що Finance бере від хоста: у Tauri — `tauri.ts` (SQLite через Rust-команди),
 * у браузері — `mock.ts` (sql.js + IndexedDB, демо-дані). Екрани не знають, котрий.
 */
export interface FinancePlatform {
  /** Демо-база в браузері (а не справжня на пристрої). */
  readonly mock: boolean;
  /** Префікс нового `device_id`: `web`, `pc`, `android`. */
  readonly deviceKind: string;
  /** Відкрити SQLite. Помилка читання збереженої бази — виняток (не нова порожня база). */
  openSql(): Promise<OpenedSql>;
  /** Шторка сповіщень (нагадування про підписки); null — немає (ПК). */
  notify(): Promise<FinanceNotify | null>;
  /**
   * GET для ринкових даних (`MarketData` у modules/finance): у Tauri — plugin-http зі scope лише
   * на хости НБУ, Yahoo і CoinGecko; у браузерному демо — фікстури без мережі.
   */
  readonly http?: HttpGet;
  /** Фіксовані курси замість ринку (лише якщо `http` немає). */
  readonly rates?: RatesLookup;
}

let current: Promise<FinancePlatform> | null = null;

export function getPlatform(): Promise<FinancePlatform> {
  // Динамічний імпорт: sql.js і IndexedDB не потрапляють у шлях запуску Tauri, і навпаки.
  current ??= isTauri()
    ? import("./tauri").then((m) => m.tauriPlatform)
    : import("./mock").then((m) => m.mockPlatform);
  return current;
}
