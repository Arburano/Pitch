import type { Embedder, FileRef, IndexStore } from "@study/search";

export interface Root {
  path: string;
  name: string;
}

export interface Scan {
  files: FileRef[];
  /** Теки, які зараз недоступні (витягнутий диск): їхні записи не видаляються з індексу. */
  offline: string[];
}

export interface Saved {
  decision: "keep" | "delete";
  /** Рішення діє, лише поки файл той самий: новий файл за тим самим шляхом його не успадковує. */
  size: number;
  modified: number;
}

export interface DockStore extends IndexStore {
  decisions(): Promise<Map<string, Saved>>;
  decide(path: string, saved: Saved | null): Promise<void>;
}

export interface DockEmbedder extends Embedder {
  query(text: string): Promise<Int8Array>;
  /** Завантаження ваг моделі, 0…1; `null` — уже готово або ще не починалося. */
  onDownload(listener: (fraction: number | null) => void): () => void;
}

export interface Sharing {
  /** Агент Pitch може шукати: отримує назви, теки, типи й дати. */
  search: boolean;
  /** Ще й уривки тексту зі знайдених файлів. */
  fragments: boolean;
}

export interface AgentQuery {
  id: string;
  query: string;
  kinds: string[];
  limit: number;
}

export interface AgentAnswer {
  id: string;
  limit: number;
  hits: { path: string; kind: string; snippet?: string; at?: number }[];
  indexed: number;
  total: number;
}

/** Відповіді агентові Pitch; що з них вийде назовні, вирішує нативна частина. */
export interface DockAgent {
  sharing(): Promise<Sharing>;
  setSharing(value: Sharing): Promise<void>;
  /** Повертає відписку. */
  serve(handle: (query: AgentQuery) => Promise<AgentAnswer>): () => void;
}

/** Телефон: доступ до файлів, вибір теки зі списку й власний кошик. */
export interface DockPhone {
  granted(): boolean;
  /** Відкриває системний екран «Доступ до всіх файлів». */
  request(): void;
  folderChoices(): Promise<Root[]>;
  bin(): Promise<{ count: number; bytes: number }>;
  /** Повертає все на місце; відповідь — скільки не вдалося. */
  restore(): Promise<number>;
  empty(): Promise<void>;
}

/** Спільна тека між пристроями (Syncthing). */
export interface DockSync {
  folder(): Promise<string | null>;
  /** ПК — системний діалог; телефон — тека зі списку `phone.folderChoices`. */
  pick(path?: string): Promise<void>;
  off(): Promise<void>;
  write(entries: { path: string; data: object }[]): Promise<void>;
  /** Вміст файлів інших пристроїв. */
  read(): Promise<string[]>;
}

export interface DockPlatform {
  readonly sync: DockSync;
  readonly mock: boolean;
  readonly store: DockStore;
  readonly embedder: DockEmbedder;
  roots(): Promise<Root[]>;
  /** ПК: системний вибір теки (без шляху); телефон: тека зі списку `phone.folderChoices`. */
  addFolder(path?: string): Promise<Root[]>;
  /** `null` — комп'ютер. На телефоні вміст рахується лише під час пошуку або за кнопкою. */
  readonly phone: DockPhone | null;
  removeFolder(path: string): Promise<Root[]>;
  scan(): Promise<Scan>;
  /** Адреса вмісту файла для `<img>`, `<video>` і `fetch`. */
  url(path: string): string;
  hash(path: string): Promise<string>;
  /** У системний кошик; повертає шляхи, які не вдалося (зокрема змінені після сканування). */
  trash(files: FileRef[]): Promise<string[]>;
  /** `null` — платформа не вміє показати файл у теці. */
  readonly reveal: ((path: string) => Promise<void>) | null;
  /** Запуск разом із системою; `null` — платформа не вміє. */
  readonly agent: DockAgent | null;
  readonly autostart: { get(): Promise<boolean>; set(on: boolean): Promise<void> } | null;
}
