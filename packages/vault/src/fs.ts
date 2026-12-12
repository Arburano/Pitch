/**
 * Файлова система, на якій працює vault. Реалізації: `nodeFs` (CLI, тести) і адаптер
 * `tauri-plugin-fs` у додатку. Шляхи — абсолютні, розділювач `/`.
 */
export interface DirEntry {
  name: string;
  isDir: boolean;
}

export interface VaultFs {
  /** Увесь файл як UTF-8. Кидає, якщо файлу немає. */
  readText(path: string): Promise<string>;
  /** Перші `maxBytes` байтів як UTF-8 (зламані послідовності замінюються). */
  readTextPrefix(path: string, maxBytes: number): Promise<string>;
  /** Увесь файл як байти. Кидає, якщо файлу немає. */
  readBytes(path: string): Promise<Uint8Array>;
  writeText(path: string, content: string): Promise<void>;
  writeBytes(path: string, content: Uint8Array): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
  remove(path: string, options?: { recursive?: boolean }): Promise<void>;
  /** Створює теку разом з батьківськими; не кидає, якщо вже є. */
  mkdir(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  /** Вміст теки; порожній список, якщо теки немає. */
  list(path: string): Promise<DirEntry[]>;
  size(path: string): Promise<number>;
  /** SHA-256 вмісту файлу, hex у нижньому регістрі. */
  sha256(path: string): Promise<string>;
}

export function join(...parts: string[]): string {
  return parts
    .filter((p) => p !== "")
    .map((p, i) => (i === 0 ? p.replace(/\/+$/, "") : p.replace(/^\/+|\/+$/g, "")))
    .join("/");
}

export function basename(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] ?? "";
}

export function dirname(path: string): string {
  const i = path.replace(/\\/g, "/").lastIndexOf("/");
  return i <= 0 ? "/" : path.slice(0, i);
}

/** Розширення з крапкою в нижньому регістрі: `.mp4`, або `""`. */
export function extension(name: string): string {
  const base = basename(name);
  const i = base.lastIndexOf(".");
  return i <= 0 ? "" : base.slice(i).toLowerCase();
}

export function stem(name: string): string {
  const base = basename(name);
  const i = base.lastIndexOf(".");
  return i <= 0 ? base : base.slice(0, i);
}
