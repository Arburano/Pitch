import { type BookFormat, guessBookLang, sectionWords, splitLong } from "@study/core";
import { parseDocx } from "./docx";
import { parseEpub } from "./epub";
import { parseFb2 } from "./fb2";
import { parsePdf } from "./pdf";
import { parseMarkdown, parsePlain } from "./text";
import type { ParsedBook } from "./types";
import { BookError } from "./zip";

export type { ParsedBook } from "./types";
export { BookError } from "./zip";

/** Для вибору файла. */
export const BOOK_ACCEPT =
  ".epub,.fb2,.fb2.zip,.zip,.pdf,.docx,.md,.markdown,.txt,application/epub+zip,application/pdf,text/plain,text/markdown";

/** Формат за вмістом, а не лише за назвою: телефон часто віддає файл без розширення. */
export function detectFormat(name: string, bytes: Uint8Array): BookFormat {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (head.startsWith("%PDF")) return "pdf";
  if (head.startsWith("PK")) {
    if (ext === "docx" || head.includes("word/")) return "docx";
    if (/\.fb2/i.test(name) || /\.fb2/i.test(head)) return "fb2";
    return "epub";
  }
  if (head.includes("<FictionBook")) return "fb2";
  if (ext === "md" || ext === "markdown") return "md";
  return "txt";
}

/** Файл → книга у внутрішньому форматі. Кидає `BookError`. */
export async function parseBook(
  name: string,
  bytes: Uint8Array,
  options: {
    pageLabel: (from: number, to: number) => string;
    onProgress?: (fraction: number) => void;
  },
): Promise<ParsedBook> {
  const format = detectFormat(name, bytes);
  let book: ParsedBook;
  try {
    if (format === "epub") book = parseEpub(bytes);
    else if (format === "fb2") book = parseFb2(bytes);
    else if (format === "docx") book = parseDocx(bytes);
    else if (format === "md") book = parseMarkdown(bytes);
    else if (format === "txt") book = parsePlain(bytes);
    else book = await parsePdf(bytes, options);
  } catch (e) {
    throw e instanceof BookError ? e : new BookError("format", String(e));
  }
  const title = book.title || name.replace(/(\.fb2)?\.[a-z0-9]+$/i, "").replace(/_/g, " ");
  const sections = splitLong(book.sections).map((s) => ({ ...s, title: s.title || title }));
  if (sections.reduce((n, s) => n + sectionWords(s.blocks), 0) === 0) throw new BookError("empty");
  const lang =
    book.lang ?? guessBookLang(sections.flatMap((s) => s.blocks.map((b) => b.x)).join("\n"));
  return { ...book, title, lang, sections };
}
