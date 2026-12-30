import type { ConnectorHost, FileSearchHost } from "@study/agent-module";
import type { SyncTransport } from "@study/sync";
import type { VaultFs } from "@study/vault";
import { isTauri } from "@tauri-apps/api/core";
import type { ArchiveHost } from "./archive";
import type { FocusHost } from "./focus";
import type { MigrationReport } from "./notesMigrate";
import type { NotifyHost } from "./notify";
import type { SharedTree } from "./safFs";
import type { PersistedSql } from "./sqlPersist";
import type { UsageHost } from "./usage";

export type { ArchiveHost, ArchiveRecent } from "./archive";
export type { FocusHost } from "./focus";
export type { MigrationReport } from "./notesMigrate";
export type { NotifyHost } from "./notify";
export type { SharedTree } from "./safFs";
export type { UsageHost } from "./usage";

export interface OpenedSql extends PersistedSql {
  /** База відкрита лише для читання (уже відкрита в іншій вкладці). */
  readOnly: boolean;
}

export interface UpdaterHost {
  currentVersion(): Promise<string>;
  check(): Promise<{ version: string } | null>;
  /** `progress` — частка 0..1, або null, коли розмір невідомий. */
  install(onProgress: (progress: number | null) => void): Promise<void>;
}

export interface DesktopWidgetHost {
  open(): Promise<void>;
  /** Показати головне вікно (кнопка у віджеті). */
  showMain(): Promise<void>;
}

/** Сховище нотаток: ФС і абсолютний корінь (`NotesCtx` модуля `@study/notes-module`). */
export interface OpenedNotes {
  fs: VaultFs;
  root: string;
  /** Лише читання (уже відкрито в іншій вкладці). */
  readOnly: boolean;
  /** Записати відкладені зміни зараз. */
  flush(): Promise<void>;
  /**
   * Час зміни файлу (абсолютний шлях, epoch мс); null — невідомо (браузерне демо) або файлу
   * немає. Дзеркало `Задачі.md` бере його для злиття «новіша сторона перемагає».
   */
  modifiedAt(path: string): Promise<number | null>;
}

/** Ключі секретів (лише системне сховище ОС, ніколи не SQLite, нотатки чи логи). */
export type SecretKey = "gemini.key" | "groq.key" | "gas.key";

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
  /** Системний діалог вибору теки (ПК); `null` — на Android (там `shared`). */
  readonly pick: (() => Promise<string | null>) | null;
  /** Шлях для людини: ПК — як `path()`, Android зі спільною текою — `Documents/LifeOS/Notes`. */
  display(): Promise<string>;
  /** Android: спільна тека LifeOS (SAF), що переживає видалення застосунку; `null` — ПК. */
  readonly shared: SharedFolderHost | null;
}

/**
 * Спільна тека LifeOS на Android (W8c2, рішення 15 у PLAN.md): обирається системним вибором теки
 * (Storage Access Framework), дозвіл зберігається. Нотатки (а з ними `Задачі.md`) живуть у
 * `<тека>/Notes`; до вибору — у приватній `<app data>/Notes`, яку Android видаляє разом із
 * застосунком.
 */
export interface SharedFolderHost {
  /** Обрана тека, до якої ще є дозвіл; `null` — не обрано або дозвіл втрачено. */
  current(): Promise<SharedTree | null>;
  /** Тека була обрана, але дозволу вже немає (перевстановлення, відкликано) — треба обрати знову. */
  lost(): boolean;
  /**
   * Системний вибір теки → нотатки з приватної теки копіюються туди один раз (нічого не
   * перезаписується, кожен файл перевіряється). `null` — користувач скасував.
   */
  choose(): Promise<{ tree: SharedTree; report: MigrationReport } | null>;
  /** Перенесення, стара копія якого ще не прибрана (чекає підтвердження). */
  migration(): MigrationReport | null;
  /** Прибрати стару приватну копію (лише точні копії); повертає, що лишилось. */
  cleanup(): Promise<{ removed: number; kept: string[] }>;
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
  /** Транспорт синхронізації: GAS через plugin-http або конектор у пам'яті (браузерне демо). */
  syncTransport(url: string): SyncTransport;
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
  /** Використання застосунків (W8j): Android — плагін `lifeos-usage`, ПК — `supported: false`. */
  readonly usage: UsageHost;
  /** План поверх застосунків (W8k): Android — плагін `lifeos-focus`, ПК — `supported: false`. */
  readonly focus: FocusHost;
  /** Вікно-віджет на робочому столі (лише ПК, Tauri); `null` — Android і браузер. */
  readonly desktopWidget: DesktopWidgetHost | null;
  /** «Оновлення» (ПК, збірка з релізу); `null` — Android, браузер і локальні збірки. */
  readonly updater: UpdaterHost | null;
  /** Конектори до інших програм (MCP, CLI). */
  readonly connectors: ConnectorHost;
  /** Нове в Archive: Android — ContentProvider самого Archive, ПК — тека `Inbox/`. Лише читання. */
  readonly archive: ArchiveHost;
  /** Пошук у файлах комп'ютера через AI Dock; `null` — телефон. */
  readonly files: FileSearchHost | null;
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
