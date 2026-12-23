import type { BookFormat, BookSection } from "@study/core";

export interface ParsedBook {
  title: string;
  author: string | null;
  lang: string | null;
  format: BookFormat;
  sections: BookSection[];
  /** Картинки, на які посилаються блоки `img` (ключ — `src`). */
  images: Map<string, Blob>;
  cover?: Blob | null;
}
