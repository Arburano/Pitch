import type { Kind } from "./kinds";

/** Файл на диску, як його бачить сканер. */
export interface FileRef {
  path: string;
  size: number;
  /** Час зміни, мс UTC. */
  modified: number;
}

/** Запис індексу: усе перераховується з файлу, тому його можна видалити будь-коли. */
export interface IndexRecord extends FileRef {
  kind: Kind;
  /** Модель, розмірність і точність, якими пораховані вектори. */
  model: string;
  vectors: Int8Array[];
  /** Уривки тексту, по одному на вектор (документи) — для показу й пошуку за словами. */
  snippets?: string[];
  /** Мала мініатюра (фото, відео). */
  thumb?: Blob;
  sha256?: string;
  /** 64-бітний відбиток зображення (dHash), 16 hex-символів. */
  phash?: string;
  width?: number;
  height?: number;
  /** Коли знято (EXIF) або створено, мс UTC. */
  taken?: number;
  /** Чому вміст не вдалося прочитати; повтор — лише після зміни файлу. */
  error?: string;
}
