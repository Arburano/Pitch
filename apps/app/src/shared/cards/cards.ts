import {
  buildQueue,
  type Grade,
  gradeCard,
  newSrsState,
  type SavedStatus,
  startOfDay,
} from "@study/core";
import { createRepository, type NewRow, type Row, schema } from "@study/db";
import { files } from "../data/files";
import { getLocalStore } from "../data/localStore";
import { activityLogged } from "../sync/useAutoSync";

export type CardRow = Row<typeof schema.srsCard>;
export type WordRow = Row<typeof schema.vocabWord>;
export type ContextRow = Row<typeof schema.vocabContext>;
export type MarkRow = Row<typeof schema.bookMark>;

async function repos() {
  const store = await getLocalStore();
  return {
    words: createRepository(store, schema.vocabWord),
    contexts: createRepository(store, schema.vocabContext),
    cards: createRepository(store, schema.srsCard),
    log: createRepository(store, schema.srsReviewLog),
    marks: createRepository(store, schema.bookMark),
    activity: createRepository(store, schema.activityLog),
  };
}

/** Де трапилось слово: з цього складається картка. */
export interface WordContext {
  surface: string;
  sentence: string;
  translation?: string | null;
  startMs?: number;
  endMs?: number;
  sourceKind?: "video" | "song" | "book";
  sourceId?: string | null;
  sourceTitle?: string | null;
  /** Кадр відео — зберігається на пристрої. */
  frame?: Blob | null;
}

export interface NewWord {
  lemma: string;
  lang: string;
  pos?: string | null;
  ipa?: string | null;
  meaning?: string | null;
  rank?: number | null;
}

const sameWord = (lemma: string, lang: string) => (w: WordRow) =>
  w.lemma === lemma && w.lang === lang;

/** Додати слово в картки: слово (одне на лему), ще одне речення до нього і картка повторення. */
export async function addWord(word: NewWord, context: WordContext | null): Promise<string> {
  const r = await repos();
  const fields = {
    pos: word.pos ?? null,
    ipa: word.ipa ?? null,
    meaning: word.meaning ?? null,
    freqRank: word.rank ?? null,
    status: "learning" as const,
  };
  const existing = (await r.words.list()).find(sameWord(word.lemma, word.lang));
  const id = existing
    ? existing.id
    : (
        await r.words.insert({
          lemma: word.lemma,
          lang: word.lang,
          isPhrase: word.lemma.includes(" "),
          ...fields,
        })
      ).id;
  if (existing) await r.words.update(id, fields);

  if (context) {
    const { frame, ...rest } = context;
    const known = (await r.contexts.list()).some(
      (c) => c.wordId === id && c.sentence === context.sentence,
    );
    if (!known) {
      const row = await r.contexts.insert({ wordId: id, ...rest });
      if (frame) {
        const key = `frame:${row.id}`;
        await files
          .put(key, frame)
          .then(() => r.contexts.update(row.id, { frameRef: key }))
          .catch(() => undefined); // без кадру картка все одно є
      }
    }
  }
  if (!(await r.cards.list()).some((c) => c.kind === "word" && c.wordId === id))
    await r.cards.insert({ kind: "word", wordId: id, ...newSrsState(Date.now()) });
  activityLogged();
  return id;
}

/** «Знаю»: слово більше не підкреслюється й не питається. */
export async function setWordStatus(
  word: NewWord,
  status: Extract<SavedStatus, "known" | "ignored">,
): Promise<void> {
  const r = await repos();
  const existing = (await r.words.list()).find(sameWord(word.lemma, word.lang));
  if (existing) {
    await r.words.update(existing.id, { status });
    await removeCards(existing.id);
  } else {
    await r.words.insert({
      lemma: word.lemma,
      lang: word.lang,
      isPhrase: word.lemma.includes(" "),
      status,
    });
  }
  activityLogged();
}

async function removeCards(refId: string) {
  const r = await repos();
  for (const c of await r.cards.list()) if (c.wordId === refId) await r.cards.remove(c.id);
}

/** Прибрати слово з картками й реченнями. */
export async function removeWord(id: string): Promise<void> {
  const r = await repos();
  await removeCards(id);
  for (const c of await r.contexts.list())
    if (c.wordId === id) {
      if (c.frameRef) await files.remove(c.frameRef).catch(() => undefined);
      await r.contexts.remove(c.id);
    }
  await r.words.remove(id);
  activityLogged();
}

export async function updateWordMeaning(id: string, meaning: string): Promise<void> {
  await (await repos()).words.update(id, { meaning });
}

export async function listWords(): Promise<WordRow[]> {
  return (await repos()).words.list();
}

export async function wordContexts(wordId: string): Promise<ContextRow[]> {
  return (await (await repos()).contexts.list()).filter((c) => c.wordId === wordId);
}

/** Картка з довільним текстом або цитатою книги. */
export async function addTextCard(card: {
  kind: "mark" | "text";
  refId: string;
  front: string;
  back: string;
}): Promise<void> {
  const r = await repos();
  const row: NewRow<typeof schema.srsCard> = {
    kind: card.kind,
    wordId: card.refId,
    front: card.front,
    back: card.back,
    ...newSrsState(Date.now()),
  };
  const existing =
    card.kind === "mark"
      ? (await r.cards.list()).find((c) => c.kind === "mark" && c.wordId === card.refId)
      : undefined;
  if (existing) await r.cards.update(existing.id, { front: card.front, back: card.back });
  else await r.cards.insert(row);
  activityLogged();
}

export const removeCardsOf = removeCards;

export async function removeCard(id: string): Promise<void> {
  await (await repos()).cards.remove(id);
  activityLogged();
}

/** Картки з довільним текстом одного джерела (наприклад, розділу книги). */
export async function textCards(refId: string): Promise<CardRow[]> {
  return (await (await repos()).cards.list()).filter(
    (c) => c.kind === "text" && c.wordId === refId,
  );
}

/** Картка цитати, якщо її вже зроблено. */
export async function cardOf(refId: string): Promise<CardRow | null> {
  return (await (await repos()).cards.list()).find((c) => c.wordId === refId) ?? null;
}

/** Картка з усім, що потрібно для показу. */
export interface ReviewItem {
  card: CardRow;
  word?: WordRow;
  contexts: ContextRow[];
  mark?: MarkRow;
}

export async function loadQueue(now = Date.now()): Promise<ReviewItem[]> {
  const r = await repos();
  const [cards, words, contexts, marks, log] = await Promise.all([
    r.cards.list(),
    r.words.list(),
    r.contexts.list(),
    r.marks.list(),
    r.log.list(),
  ]);
  const byWord = new Map(words.map((w) => [w.id, w]));
  const byMark = new Map(marks.map((m) => [m.id, m]));
  // Картка без свого слова (видалене на іншому пристрої) не показується.
  const alive = cards.filter((c) => c.kind !== "word" || byWord.has(c.wordId));
  const first = new Map<string, number>();
  for (const l of log)
    first.set(l.cardId, Math.min(l.reviewedAt, first.get(l.cardId) ?? Number.POSITIVE_INFINITY));
  const today = startOfDay(now);
  const newToday = [...first.values()].filter((at) => at >= today).length;
  return buildQueue(alive, now, newToday).map((card) => ({
    card,
    word: card.kind === "word" ? byWord.get(card.wordId) : undefined,
    contexts: contexts
      .filter((c) => c.wordId === card.wordId)
      .sort((a, b) => b.createdAt - a.createdAt),
    mark: card.kind === "mark" ? byMark.get(card.wordId) : undefined,
  }));
}

export async function answerCard(card: CardRow, grade: Grade, now = Date.now()): Promise<void> {
  const r = await repos();
  const next = await gradeCard(card, grade, now);
  await r.cards.update(card.id, next);
  await r.log.insert({
    cardId: card.id,
    rating: grade,
    reviewedAt: now,
    snapshot: JSON.stringify({ from: card.state, ...next }),
  });
}

export async function logMinutes(kind: string, ms: number, refId: string | null = null) {
  if (ms < 1000) return;
  await (await repos()).activity.insert({
    kind,
    minutes: Math.round((ms / 60_000) * 100) / 100,
    refId,
    at: Date.now(),
  });
  activityLogged();
}
