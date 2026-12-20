import type { VaultFs } from "@study/vault";
import { isTauri } from "@tauri-apps/api/core";
import type { NotifyHost } from "./notify";
import type { PersistedSql } from "./sqlPersist";

export type { NotifyHost } from "./notify";

export interface OpenedSql extends PersistedSql {
  /** База відкрита лише для читання (уже відкрита в іншій вкладці). */
  readOnly: boolean;
}

/** Сховище нотаток: ФС і абсолютний корінь (`NotesCtx` модуля `@study/notes-module`). */
export interface OpenedNotes {
  fs: VaultFs;
  root: string;
  /** Лише читання (уже відкрито в іншій вкладці). */
  readOnly: boolean;
  /** Записати відкладені зміни зараз. */
  flush(): Promise<void>;
}

/** Ключі секретів (лише системне сховище ОС, ніколи не SQLite, нотатки чи логи). */
export type SecretKey = "gemini.key" | "groq.key";

/** Системне сховище ключів (Keystore / Credential Manager / Secret Service / Keychain). */
export interface SecretsHost {
  get(key: SecretKey): Promise<string | null>;
  /** `null` — видалити. */
  set(key: SecretKey, value: string | null): Promise<void>;
}

/** Тека нотаток на диску (лише Tauri). */
export interface NotesFolderHost {
  /** Тека, з якою працює застосунок зараз (абсолютний шлях, розділювач `/`). */
  path(): Promise<string>;
  /** Типова: Android — `<app data>/Notes`, ПК — `~/Documents/LifeOS/Notes`. */
  isDefault(): boolean;
  /** Зберегти обрану теку (`null` — повернутись до типової); повертає шлях, який тепер діє. */
  set(path: string | null): Promise<string>;
  /** Системний діалог вибору теки (ПК); `null` — на Android вибору немає. */
  readonly pick: (() => Promise<string | null>) | null;
}

/** `fetch` для зовнішніх API (Gemini). */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Усе, що Workspace бере від хоста: у Tauri — `tauri.ts` (SQLite через Rust, тека нотаток,
 * ключ у системному сховищі, Gemini через plugin-http), у браузері — `mock.ts` (sql.js +
 * IndexedDB, демо-дані, ключ лише в пам'яті). Екрани не знають, котрий.
 */
export interface WorkspacePlatform {
  /** Демо-база в браузері (а не справжня на пристрої). */
  readonly mock: boolean;
  /** Префікс нового `device_id`: `web`, `pc`, `android`. */
  readonly deviceKind: string;
  /** Відкрити SQLite. Помилка читання збереженої бази — виняток (не нова порожня база). */
  openSql(): Promise<OpenedSql>;
  /**
   * Відкрити сховище нотаток (`.md`). У браузері — `MemoryFs` з копією в IndexedDB і демо-сховищем;
   * у Tauri — тека на диску. Помилка читання — виняток (не порожнє сховище).
   */
  openNotes(): Promise<OpenedNotes>;
  /** `null` — ключ живе лише в пам'яті вкладки (браузер). */
  readonly secrets: SecretsHost | null;
  /** `null` — тека нотаток не налаштовується (браузерне демо). */
  readonly notesFolder: NotesFolderHost | null;
  /** HTTP для Gemini; `null` — `globalThis.fetch` (браузер). */
  readonly fetch: FetchFn | null;
  /**
   * Чи можна показувати сповіщення через браузерний `Notification`. У Tauri — ні: сповіщення
   * пристрою — плагін `lifeos-notify` (`notify`).
   */
  readonly browserNotifications: boolean;
  /**
   * Шторка сповіщень (W7): Android — плагін `lifeos-notify`; браузерне демо — фейк, що лише
   * записує виклики; `null` — ПК (лишаються тости).
   */
  readonly notify: NotifyHost | null;
}

/** Синхронно: чи працюємо в Tauri (для UI, що не чекає на `getPlatform()`). */
export const inTauri = (): boolean => isTauri();

let current: Promise<WorkspacePlatform> | null = null;

export function getPlatform(): Promise<WorkspacePlatform> {
  // Динамічний імпорт: sql.js і IndexedDB не потрапляють у шлях запуску Tauri, і навпаки.
  current ??= isTauri()
    ? import("./tauri").then((m) => m.tauriPlatform())
    : import("./mock").then((m) => m.mockPlatform);
  return current;
}
