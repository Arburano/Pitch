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

export interface DockPlatform {
  readonly mock: boolean;
  readonly store: DockStore;
  readonly embedder: DockEmbedder;
  roots(): Promise<Root[]>;
  /** Системний вибір теки; шлях зі сторінки не приймається. */
  addFolder(): Promise<Root[]>;
  removeFolder(path: string): Promise<Root[]>;
  scan(): Promise<Scan>;
  /** Адреса вмісту файла для `<img>`, `<video>` і `fetch`. */
  url(path: string): string;
  hash(path: string): Promise<string>;
  /** У системний кошик; повертає шляхи, які не вдалося (зокрема змінені після сканування). */
  trash(files: FileRef[]): Promise<string[]>;
  reveal(path: string): Promise<void>;
  /** Запуск разом із системою; `null` — платформа не вміє. */
  readonly autostart: { get(): Promise<boolean>; set(on: boolean): Promise<void> } | null;
}
