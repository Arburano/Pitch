import type { HttpGet, RatesLookup } from "@study/finance-module";
import type { SyncTransport } from "@study/sync";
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
  /** Ключ конектора синхронізації (F9). */
  readonly secrets: SecretsHost;
  /**
   * Транспорт синхронізації до веб-застосунку GAS: у Tauri — plugin-http (scope лише
   * script.google.com і script.googleusercontent.com), у демо — конектор у пам'яті без мережі.
   */
  syncTransport(url: string): SyncTransport;
  /** Експорт CSV/JSON і відновлення. */
  readonly files: FilesHost;
}

/** Ключі в системному сховищі (whitelist у src-tauri/src/secrets.rs). */
export type SecretKey = "gas.key";

/**
 * Секрети: у Tauri — системне сховище ОС (keyring), у браузерному демо — лише пам'ять вкладки.
 * Значення не логуються й не потрапляють у SQLite, синхронізацію чи експорт.
 */
export interface SecretsHost {
  get(key: SecretKey): Promise<string | null>;
  /** null або "" — видалити. */
  set(key: SecretKey, value: string | null): Promise<void>;
}

/** Збереження експорту й читання резервної копії (діалоги ОС або завантаження в браузері). */
export interface FilesHost {
  /** Зберегти текст; повертає шлях/назву або null, якщо користувач скасував. */
  save(fileName: string, kind: "csv" | "json", contents: string): Promise<string | null>;
  /** Обрати JSON-файл і прочитати; null — скасовано. */
  open(): Promise<string | null>;
}

let current: Promise<FinancePlatform> | null = null;

export function getPlatform(): Promise<FinancePlatform> {
  // Динамічний імпорт: sql.js і IndexedDB не потрапляють у шлях запуску Tauri, і навпаки.
  current ??= isTauri()
    ? import("./tauri").then((m) => m.tauriPlatform)
    : import("./mock").then((m) => m.mockPlatform);
  return current;
}
