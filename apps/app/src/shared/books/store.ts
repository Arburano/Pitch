import { type BookError, parseBook } from "@study/books";
import {
  type Block,
  type BookFormat,
  byPlace,
  sectionWords,
  type TextRange,
  uuidv7,
} from "@study/core";
import {
  createRepository,
  deleteBookSections,
  listBookSections,
  type Row,
  readBookBlocks,
  schema,
  writeBookSections,
} from "@study/db";
import { type MarkRow, removeCardsOf } from "../cards/cards";
import { files } from "../data/files";
import { getLocalStore } from "../data/localStore";
import { activityLogged } from "../sync/useAutoSync";

export type BookRow = Row<typeof schema.book>;
export type MarkKind = MarkRow["kind"];
/** Види виділення; `note` — нотатка до розділу чи книги, без цитати. */
export const QUOTE_KINDS = ["thought", "fact", "term", "question"] as const;
export type QuoteKind = (typeof QUOTE_KINDS)[number];

export interface TocItem {
  idx: number;
  title: string;
  level: number;
  words: number;
}

async function repos() {
  const store = await getLocalStore();
  return {
    db: store.db,
    books: createRepository(store, schema.book),
    marks: createRepository(store, schema.bookMark),
  };
}

const filePrefix = (bookId: string) => `book:${bookId}:`;
export const coverKey = (bookId: string) => `${filePrefix(bookId)}cover`;
export const imageKey = (bookId: string, src: string) => `${filePrefix(bookId)}img:${src}`;

/** Читалка дописує місце, вже закриваючись: полиця має дочекатися і показати нове. */
let saving: Promise<unknown> = Promise.resolve();

/** Книги, останні відкриті — першими. */
export async function listBooks(): Promise<BookRow[]> {
  await saving.catch(() => undefined);
  const at = (b: BookRow) => b.lastReadAt ?? b.createdAt;
  return (await (await repos()).books.list()).sort((a, b) => at(b) - at(a));
}

export async function getBook(id: string): Promise<BookRow | null> {
  await saving.catch(() => undefined);
  return (await (await repos()).books.get(id)) ?? null;
}

/** Зміст; порожній — текст книги лежить на іншому пристрої. */
export async function loadToc(bookId: string): Promise<TocItem[]> {
  return listBookSections((await repos()).db, bookId);
}

export async function loadBlocks(bookId: string, section: number): Promise<Block[] | null> {
  const json = await readBookBlocks((await repos()).db, bookId, section);
  return json ? (JSON.parse(json) as Block[]) : null;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type AddBookError = BookError["reason"] | "save" | "other";
export class AddBookFailure extends Error {
  constructor(readonly reason: AddBookError) {
    super(reason);
  }
}

/**
 * Файл → книга на цьому пристрої. Той самий файл вдруге (або книга, що прийшла синхронізацією з
 * іншого пристрою) не дублюється: впізнаємо за sha256 і лише дописуємо текст.
 * `expected` — потрібна саме ця книга.
 */
export async function addBook(
  file: File,
  options: {
    pageLabel: (from: number, to: number) => string;
    onProgress?: (fraction: number) => void;
    expected?: BookRow;
  },
): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const fileHash = await sha256(bytes);
  if (options.expected && options.expected.fileHash !== fileHash) throw new AddBookFailure("other");
  const r = await repos();
  const known =
    options.expected ?? (await r.books.list()).find((b) => b.fileHash === fileHash) ?? null;
  if (known && (await listBookSections(r.db, known.id)).length > 0) return known.id;

  const parsed = await parseBook(file.name, bytes, options).catch((e: BookError) => {
    throw new AddBookFailure(e.reason);
  });
  const id = known?.id ?? uuidv7();
  const rows = parsed.sections.map((s, idx) => ({
    idx,
    title: s.title,
    level: s.level,
    words: sectionWords(s.blocks),
    blocks: JSON.stringify(s.blocks),
  }));
  try {
    for (const [src, blob] of parsed.images) await files.put(imageKey(id, src), blob);
    if (parsed.cover) await files.put(coverKey(id), parsed.cover);
    await writeBookSections(r.db, id, rows);
    if (!known)
      await r.books.insert({
        id,
        title: parsed.title,
        author: parsed.author,
        format: parsed.format satisfies BookFormat,
        fileHash,
        lang: parsed.lang,
        words: rows.reduce((n, s) => n + s.words, 0),
        sections: rows.length,
      });
  } catch {
    // Немає місця: не лишаємо половину книги.
    await files.removeAll(filePrefix(id)).catch(() => undefined);
    await deleteBookSections(r.db, id).catch(() => undefined);
    throw new AddBookFailure("save");
  }
  return id;
}

export async function patchBook(
  id: string,
  patch: Partial<
    Pick<
      BookRow,
      | "title"
      | "author"
      | "positionSection"
      | "positionBlock"
      | "progress"
      | "lastReadAt"
      | "finished"
      | "aiAllowed"
    >
  >,
): Promise<void> {
  const write = saving
    .catch(() => undefined)
    .then(async () => (await repos()).books.update(id, patch));
  saving = write;
  await write;
}

/** Джерело карток із тез і термінів розділу. */
export const sectionRef = (bookId: string, section: number) => `${bookId}:${section}`;

/** Прибрати книгу з усіма цитатами й картками з них. */
export async function removeBook(id: string): Promise<void> {
  const r = await repos();
  for (const m of await listMarks(id)) await removeMark(m.id);
  const sections = (await r.books.get(id))?.sections ?? 0;
  for (let i = 0; i < sections; i++) await removeCardsOf(sectionRef(id, i));
  await r.books.remove(id);
  await deleteBookSections(r.db, id);
  await files.removeAll(filePrefix(id)).catch(() => undefined);
  activityLogged();
}

/** Цитати й нотатки в порядку книги; без `bookId` — з усіх книг. */
export async function listMarks(bookId?: string): Promise<MarkRow[]> {
  return (await (await repos()).marks.list())
    .filter((m) => !bookId || m.bookId === bookId)
    .sort(byPlace);
}

export async function addQuote(
  bookId: string,
  section: number,
  range: TextRange,
  quote: string,
  kind: QuoteKind,
): Promise<MarkRow> {
  const row = await (await repos()).marks.insert({ bookId, section, ...range, quote, kind });
  activityLogged();
  return row;
}

/** Нотатка до розділу, а з `section = null` — до книги. Порожня — прибирається. */
export async function saveNote(
  bookId: string,
  section: number | null,
  note: string,
  existing: MarkRow | undefined,
): Promise<void> {
  const r = await repos();
  const text = note.trim();
  if (existing) {
    if (text) await r.marks.update(existing.id, { note: text });
    else await r.marks.remove(existing.id);
  } else if (text) await r.marks.insert({ bookId, section, kind: "note", note: text });
  activityLogged();
}

export async function patchMark(
  id: string,
  patch: Partial<Pick<MarkRow, "kind" | "note">>,
): Promise<void> {
  await (await repos()).marks.update(id, patch);
  activityLogged();
}

export async function removeMark(id: string): Promise<void> {
  await removeCardsOf(id);
  await (await repos()).marks.remove(id);
  activityLogged();
}
