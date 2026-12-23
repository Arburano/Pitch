import type { SyncSecrets, SyncTransport } from "@study/sync";
import { isTauri } from "@tauri-apps/api/core";
import type { PersistedSql } from "./sqlPersist";

export interface OpenedSql extends PersistedSql {
  /** База відкрита лише для читання (уже відкрита в іншій вкладці). */
  readOnly: boolean;
}

/** Тренування, що триває (для постійного сповіщення). */
export interface WorkoutNote {
  id: string;
  title: string;
  /** Початок, мс UTC. */
  startedAt: number;
}

/**
 * Сигнал кінця відпочинку. У браузері й на ПК — вібрація (якщо є) і короткий тон Web Audio
 * у вкладці; на Android — сповіщення `lifeos-notify` з точним будильником, що спрацює й
 * з вимкненим екраном, плюс «тренування триває» в шторці (`platform/notify.ts`).
 */
export interface RestAlarmHost {
  /** Запланувати сигнал на момент `atMs` (мс UTC); повторний виклик замінює попередній. */
  schedule(atMs: number, opts: { sound: boolean; vibrate: boolean; title?: string }): void;
  cancel(): void;
  /** Тренування почалось / триває (`WorkoutNote`) або завершене чи скасоване (`null`). */
  workout(w: WorkoutNote | null): void;
  /** «Стоп» відпочинку зі шторки → пропустити відпочинок у сесії. Повертає відписку. */
  onSkip(fn: () => void): () => void;
  /** Підписи сповіщень мовою UI (ключі — `Labels` у Kotlin плагіна). */
  labels(labels: Record<string, string>): void;
}

/** Збереження файлу: діалог ОС (Tauri) або завантаження в браузері. */
export interface FilesHost {
  /** Повертає шлях / назву або `null`, якщо користувач скасував. Помилка — виняток. */
  save(fileName: string, kind: "md" | "json", contents: string): Promise<string | null>;
}

/**
 * Усе, що Sport бере від хоста: у Tauri — `tauri.ts` (SQLite через Rust-команди, шторка
 * Android, синхронізація), у браузері — `mock.ts` (sql.js + IndexedDB, демо-дані). Екрани не знають, котрий.
 */
export interface SportPlatform {
  /** Демо-база в браузері (а не справжня на пристрої). */
  readonly mock: boolean;
  /** Префікс нового `device_id`: `web`, `pc`, `android`. */
  readonly deviceKind: string;
  /** Відкрити SQLite. Помилка читання збереженої бази — виняток (не нова порожня база). */
  openSql(): Promise<OpenedSql>;
  /** Сигнал кінця відпочинку й сповіщення тренування. */
  readonly restAlarm: RestAlarmHost;
  readonly files: FilesHost;
  /** Ключ конектора: системне сховище; `null` — лише пам'ять вкладки (браузер). */
  readonly secrets: SyncSecrets | null;
  /** Зв'язок із конектором синхронізації за адресою `…/exec`. */
  syncTransport(url: string): SyncTransport;
}

let current: Promise<SportPlatform> | null = null;

export function getPlatform(): Promise<SportPlatform> {
  // Динамічний імпорт: sql.js і IndexedDB не потрапляють у шлях запуску Tauri, і навпаки.
  current ??= isTauri()
    ? import("./tauri").then((m) => m.createTauriPlatform())
    : import("./mock").then((m) => m.mockPlatform);
  return current;
}
