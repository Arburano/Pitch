import {
  createRng,
  nextPassage,
  type Passage,
  pickPassage,
  READING_TEXTS,
  type ReadingModeId,
  type ReadingResult,
  shuffle,
} from "@study/core";
import { ensureAi } from "../../../shared/ai/consent";
import { passageQuestions } from "../../../shared/books/ai";
import { listBooks, loadBlocks, loadToc } from "../../../shared/books/store";
import { useSettings } from "../../../shared/settings/store";

export interface LoadedPassage {
  passage: Passage;
  kind: "builtin" | "book";
  /** Цей текст уже читали: результат не зарахується. */
  seen: boolean;
}

export class PassageError extends Error {
  constructor(readonly reason: "noBook" | "noPassage" | "noQuestions") {
    super(reason);
  }
}

/** Вбудований текст, який чекає найдовше. null — читаємо з книги, уривок з'явиться на старті. */
export function builtinPassage(attempts: readonly ReadingResult[]): LoadedPassage | null {
  const source = useSettings.getState().readingSource;
  if (source === "book") return null;
  const next = nextPassage(READING_TEXTS[source], attempts);
  return next ? { ...next, kind: "builtin" } : null;
}

/** Випадковий уривок книги і питання до нього. null — людина не погодилась надсилати текст. */
export async function bookPassage(
  mode: ReadingModeId,
  attempts: readonly ReadingResult[],
): Promise<LoadedPassage | null> {
  const books = (await listBooks()).filter((b) => b.aiAllowed);
  const chosen = useSettings.getState().readingBook;
  const book = books.find((b) => b.id === chosen) ?? books[0];
  if (!book) throw new PassageError("noBook");
  if (!(await ensureAi())) return null;
  const toc = await loadToc(book.id);
  const rng = createRng();
  for (const section of shuffle(
    rng,
    toc.map((_, i) => i),
  )) {
    const blocks = await loadBlocks(book.id, section);
    const picked = blocks && pickPassage(rng, blocks, 220, mode === "find" ? 3 : 1);
    if (!picked) continue;
    const questions = await passageQuestions(picked.paragraphs);
    if (questions.length < 3) throw new PassageError("noQuestions");
    const id = `${book.id}:${section}:${picked.start}`;
    return {
      kind: "book",
      seen: attempts.some((a) => a.sourceId === id),
      passage: {
        id,
        title: toc[section]?.title ?? book.title,
        paragraphs: picked.paragraphs,
        questions,
      },
    };
  }
  throw new PassageError("noPassage");
}
