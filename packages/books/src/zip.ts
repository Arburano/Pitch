import { unzipSync } from "fflate";

export class BookError extends Error {
  constructor(
    /** drm — захищений файл; empty — немає тексту (скан); format — не вдалося розібрати. */
    readonly reason: "drm" | "empty" | "format",
    message?: string,
  ) {
    super(message ?? reason);
  }
}

/** Більше в пам'яті телефона не розпаковуємо. */
const MAX_UNPACKED = 300 * 1024 * 1024;

export class Zip {
  private readonly files: Record<string, Uint8Array>;
  constructor(bytes: Uint8Array) {
    let total = 0;
    try {
      this.files = unzipSync(bytes, {
        filter: (f) => {
          // Звук і відео з книги не показуємо.
          if (/\.(mp3|m4a|mp4|ogg|webm|otf|ttf|woff2?)$/i.test(f.name)) return false;
          total += f.originalSize;
          if (total > MAX_UNPACKED) throw new BookError("format", "too large");
          return true;
        },
      });
    } catch (e) {
      throw e instanceof BookError ? e : new BookError("format", String(e));
    }
  }
  bytes(path: string): Uint8Array | undefined {
    return this.files[path] ?? this.files[decodeURIComponentSafe(path)];
  }
  text(path: string): string | undefined {
    const bytes = this.bytes(path);
    return bytes && decodeText(bytes);
  }
  get names(): string[] {
    return Object.keys(this.files);
  }
}

export function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Текст у невідомому кодуванні: BOM → `encoding="…"` → UTF-8 → windows-1251. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const declared = /encoding=["']([\w-]+)["']/i.exec(head)?.[1];
  if (declared && !/^utf-?8$/i.test(declared)) {
    try {
      return new TextDecoder(declared).decode(bytes);
    } catch {
      // Невідома назва кодування — пробуємо далі.
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1251").decode(bytes);
  }
}

export function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) throw new BookError("format", "bad XML");
  return doc;
}

/** XHTML книги: зіпсований XML розбираємо як звичайний HTML. */
export function parseMarkup(text: string): Document {
  const doc = new DOMParser().parseFromString(text, "application/xhtml+xml");
  return doc.getElementsByTagName("parsererror").length > 0
    ? new DOMParser().parseFromString(text, "text/html")
    : doc;
}

/** Елементи за локальною назвою — без огляду на простір імен. */
export const all = (root: Document | Element, name: string): Element[] => [
  ...root.getElementsByTagNameNS("*", name),
];
export const textOf = (el: Element | undefined): string | null =>
  el?.textContent?.replace(/\s+/g, " ").trim() || null;

export function mimeOf(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const types: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
  };
  return types[ext] ?? "application/octet-stream";
}

export const blobOf = (bytes: Uint8Array, type: string): Blob =>
  new Blob([new Uint8Array(bytes)], { type });
