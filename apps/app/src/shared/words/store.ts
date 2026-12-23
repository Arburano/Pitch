import { distinctWords, type SavedStatus, type WordStatus, wordStatus } from "@study/core";
import { type WordInfo, wordInfos } from "@study/db";
import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { listWords } from "../cards/cards";
import { getLocalStore } from "../data/localStore";
import { useDictionary } from "../dictionary";
import { useSettings } from "../settings/store";

interface SavedWord {
  id: string;
  status: SavedStatus;
}

/** Слова людини: лема → статус. Оновлюється після кожного додавання чи видалення. */
export const useSavedWords = create<{
  words: ReadonlyMap<string, SavedWord>;
  refresh: () => Promise<void>;
}>()((set) => ({
  words: new Map(),
  refresh: async () => {
    const rows = await listWords().catch(() => []);
    set({ words: new Map(rows.map((w) => [w.lemma, { id: w.id, status: w.status }])) });
  },
}));

export type StatusOf = (norm: string) => WordStatus | undefined;

/** Статус кожного слова тексту: у картках, нове, знайоме. Без словника відомі лише збережені. */
export function useWordStatuses(texts: readonly string[]): StatusOf {
  const info = useDictionary((s) => s.info);
  const refreshDictionary = useDictionary((s) => s.refresh);
  const { words, refresh } = useSavedWords();
  const knownTop = useSettings((s) => s.knownTop);
  const [infos, setInfos] = useState<Map<string, WordInfo>>(new Map());

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (info === undefined) void refreshDictionary();
  }, [info, refreshDictionary]);
  useEffect(() => {
    let alive = true;
    if (!info || texts.length === 0) {
      setInfos(new Map());
      return;
    }
    getLocalStore()
      .then((store) => wordInfos(store, distinctWords(texts)))
      .then((m) => alive && setInfos(m))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [info, texts]);

  return useMemo<StatusOf>(
    () => (norm) => {
      const i = infos.get(norm);
      const saved = words.get(i?.lemma ?? norm) ?? words.get(norm);
      if (!i && !saved) return undefined;
      return wordStatus(i, saved?.status, knownTop);
    },
    [infos, words, knownTop],
  );
}
