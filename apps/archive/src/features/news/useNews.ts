import {
  type DigestPeriod,
  entriesForPeriod,
  isNewsStale,
  makeDigest,
  type NewsCache,
  refreshNews,
} from "@study/inbox";
import type { Source } from "@study/vault";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n";
import { useArchive } from "../../shared/data";
import { digestLanguage, localNewsStore, newsLlm, newsReader } from "../../shared/news";
import { type AiProblem, aiProblem } from "../../shared/research";

export interface NewsApi {
  ready: boolean;
  cache: NewsCache;
  /** `null` until the sources are read from the vault. */
  sources: Source[] | null;
  refreshing: boolean;
  /** Localized line when the last refresh failed as a whole (the old cache stays). */
  refreshError: string | null;
  /** Period being digested, with the number of entries sent. */
  digesting: { period: DigestPeriod; count: number } | null;
  digestProblem: AiProblem | null;
  refresh(only?: string): Promise<void>;
  refreshIfStale(): Promise<void>;
  makeDigest(period: DigestPeriod): Promise<void>;
  reloadSources(): Promise<void>;
  addSource(input: { type: string; handle: string; name?: string; about?: string }): Promise<void>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  removeSource(id: string): Promise<void>;
}

/** Sources (vault) + merged local cache + refresh and digest, shared by the News and Sources screens. */
export function useNews(): NewsApi {
  const { state, prefs } = useArchive();
  const { locale, t } = useI18n();
  const ready = state.status === "ready" ? state : null;
  const store = useMemo(() => localNewsStore(), []);
  const [cache, setCache] = useState<NewsCache>(() => store.read());
  const cacheRef = useRef(cache);
  const [sources, setSources] = useState<Source[] | null>(null);
  const sourcesRef = useRef<Source[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const busy = useRef(false);
  const [digesting, setDigesting] = useState<NewsApi["digesting"]>(null);
  const [digestProblem, setDigestProblem] = useState<AiProblem | null>(null);

  const commit = useCallback(
    async (next: NewsCache) => {
      cacheRef.current = next;
      setCache(next);
      await store.save(next);
    },
    [store],
  );

  const reloadSources = useCallback(async () => {
    if (!ready) return;
    const list = await ready.vault.listSources();
    sourcesRef.current = list;
    setSources(list);
  }, [ready]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: читаємо при появі vault
  useEffect(() => {
    void reloadSources();
  }, [ready?.vault]);

  const refresh = useCallback(
    async (only?: string) => {
      if (!ready || busy.current) return;
      busy.current = true;
      setRefreshing(true);
      setRefreshError(null);
      try {
        const list = await ready.vault.listSources();
        sourcesRef.current = list;
        setSources(list);
        const reader = await newsReader(ready.platform);
        const { cache: next } = await refreshNews(cacheRef.current, {
          reader,
          sources: list,
          now: new Date(),
          ...(only ? { only } : {}),
        });
        await commit(next);
      } catch (e) {
        console.error("News refresh failed", e);
        setRefreshError(t("news.refreshFailed"));
      } finally {
        busy.current = false;
        setRefreshing(false);
      }
    },
    [ready, commit, t],
  );

  const refreshIfStale = useCallback(async () => {
    if (isNewsStale(cacheRef.current, new Date())) await refresh();
  }, [refresh]);

  const digest = useCallback(
    async (period: DigestPeriod) => {
      if (!ready || digesting) return;
      const now = new Date();
      const used = entriesForPeriod(cacheRef.current.entries, period, now);
      if (used.length === 0) return;
      setDigestProblem(null);
      setDigesting({ period, count: Math.min(used.length, 80) });
      try {
        const llm = await newsLlm(ready.platform, prefs);
        const next = await makeDigest(cacheRef.current, {
          llm,
          period,
          language: digestLanguage(locale),
          sources: sourcesRef.current,
          now,
        });
        if (next) await commit(next);
      } catch (e) {
        setDigestProblem(aiProblem(e));
      } finally {
        setDigesting(null);
      }
    },
    [ready, digesting, prefs, locale, commit],
  );

  return {
    ready: ready !== null,
    cache,
    sources,
    refreshing,
    refreshError,
    digesting,
    digestProblem,
    refresh,
    refreshIfStale,
    makeDigest: digest,
    reloadSources,
    async addSource(input) {
      if (!ready) return;
      const s = await ready.vault.addSource(input);
      await reloadSources();
      // Читаємо нове джерело одразу, не чекаючи повного оновлення.
      void refresh(s.id);
    },
    async setEnabled(id, enabled) {
      if (!ready) return;
      await ready.vault.updateSource(id, { watch: enabled ? "daily" : "off" });
      await reloadSources();
    },
    async removeSource(id) {
      if (!ready) return;
      await ready.vault.deleteSource(id);
      await reloadSources();
    },
  };
}
