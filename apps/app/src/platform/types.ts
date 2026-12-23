import type { SqlExecutor } from "@study/db";

/** Простий key-value для налаштувань (не для секретів і не для навчальних даних — ті йдуть у SQLite). */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Ключі API тощо. Ніколи не потрапляють у SQLite, логи чи синхронізацію. */
export interface SecretStore {
  get(key: string): Promise<string | null>;
  /** null — видалити. */
  set(key: string, value: string | null): Promise<void>;
}

/** Нова версія застосунку з GitHub Releases. */
export interface AppUpdate {
  version: string;
  notes: string;
}

/**
 * Оновлення з GitHub Releases (docs/ARCHITECTURE.md, «Оновлення»).
 * - `install` — ПК: підписаний інсталятор завантажується й ставиться в застосунку, потім перезапуск;
 * - `download` — Android: відкривається посилання на APK, далі системний інсталятор;
 * - `null` — недоступно (браузер або збірка без ключа підпису).
 */
export interface Updater {
  mode: "install" | "download" | null;
  currentVersion(): Promise<string>;
  check(): Promise<AppUpdate | null>;
  /** `progress` — частка 0..1, або null, коли розмір невідомий. */
  install(onProgress: (progress: number | null) => void): Promise<void>;
}

/** Доріжка субтитрів YouTube. */
export interface CaptionTrack {
  lang: string;
  name: string;
  /** Автоматичні (розпізнавання мовлення), а не від автора. */
  auto: boolean;
}

/** Субтитри YouTube через yt-dlp (ПК); Android — пізніше через NewPipe, у браузері — немає. */
export interface YouTubeTools {
  available: boolean;
  /** Версія yt-dlp; null — ще не завантажено. */
  toolVersion(): Promise<string | null>;
  /** Завантажити або оновити yt-dlp (з перевіркою SHA-256). Повертає версію. */
  installTool(): Promise<string>;
  captions(videoId: string): Promise<CaptionTrack[]>;
  /** Текст доріжки у форматі json3 (`parseYouTubeJson3`). */
  caption(videoId: string, lang: string, auto: boolean): Promise<string>;
}

/** Мережевий запит до зовнішніх API (TMDB, субтитри, LRCLIB, Gemini, Groq): у Tauri — без CORS, лише дозволені хости. */
export type HttpFetch = (
  url: string,
  init?: Pick<RequestInit, "headers" | "method" | "body" | "signal" | "redirect">,
) => Promise<Response>;

export interface Platform {
  kind: "web" | "tauri";
  /** Префікс device_id: `pc`, `android`, `web`. */
  deviceKind: "pc" | "android" | "web";
  kv: KeyValueStore;
  secrets: SecretStore;
  /** Транспорт до локальної SQLite (відкривається ліниво, один раз). */
  openSql(): Promise<SqlExecutor>;
  /** Повноекранний режим вікна (плеєр). У браузері — Fullscreen API документа. */
  setFullscreen(on: boolean): Promise<void>;
  /** Підписка на вихід/вхід у повний екран ззовні (Esc у браузері, системні жести). */
  onFullscreenChange(cb: (on: boolean) => void): () => void;
  updater: Updater;
  youtube: YouTubeTools;
  fetch: HttpFetch;
}
