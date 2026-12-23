import type { Block } from "@study/core";
import { useCallback, useEffect, useState } from "react";
import { type BookRow, getBook, loadBlocks, loadToc, sectionRef } from "../../shared/books/store";
import { addTextCard, removeCard, textCards } from "../../shared/cards/cards";

export interface Chapter {
  book: BookRow;
  title: string;
  blocks: Block[];
}

/** Розділ для переказу чи розбору; null — ще вантажиться, `missing` — немає тексту на пристрої. */
export function useChapter(bookId: string, section: number): Chapter | "missing" | null {
  const [chapter, setChapter] = useState<Chapter | "missing" | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([getBook(bookId), loadToc(bookId), loadBlocks(bookId, section)])
      .then(([book, toc, blocks]) => {
        if (!alive) return;
        setChapter(
          book && blocks ? { book, title: toc[section]?.title ?? book.title, blocks } : "missing",
        );
      })
      .catch(() => alive && setChapter("missing"));
    return () => {
      alive = false;
    };
  }, [bookId, section]);
  return chapter;
}

/** Картки з тез і термінів розділу: що вже додано (за питанням) і перемикач. */
export function useChapterCards(bookId: string, section: number) {
  const ref = sectionRef(bookId, section);
  const [cards, setCards] = useState<ReadonlyMap<string, string>>(new Map());
  const refresh = useCallback(async () => {
    const rows = await textCards(ref);
    setCards(new Map(rows.map((c) => [c.front ?? "", c.id])));
  }, [ref]);
  useEffect(() => void refresh().catch(() => undefined), [refresh]);

  const toggle = useCallback(
    async (front: string, back: string) => {
      const id = cards.get(front);
      if (id) await removeCard(id);
      else await addTextCard({ kind: "text", refId: ref, front, back });
      await refresh();
    },
    [cards, ref, refresh],
  );
  const addAll = useCallback(
    async (list: readonly { front: string; back: string }[]) => {
      for (const c of list)
        if (!cards.has(c.front)) await addTextCard({ kind: "text", refId: ref, ...c });
      await refresh();
    },
    [cards, ref, refresh],
  );
  return { has: (front: string) => cards.has(front), toggle, addAll };
}
