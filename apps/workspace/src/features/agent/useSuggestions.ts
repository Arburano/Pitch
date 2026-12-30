import type { Suggestion } from "@study/agent-module";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { geminiKeyStore, groqKeyStore } from "../../shared/agentHost";
import { agentRoutines } from "../../shared/agentRoutines";
import { useWorkspace } from "../../shared/data";
import { useMinute } from "../../shared/minute";

/** Останній список: щоб порожній чат не блимав, поки команда перевіряє слот. */
let last: Suggestion[] = [];

/** Запити під час доби й розклад; модель — лише з ключем і ввімкненою проактивністю. */
export function useSuggestions() {
  const { mutate, readOnly } = useWorkspace();
  const gemini = useSyncExternalStore(geminiKeyStore.subscribe, geminiKeyStore.has);
  const groq = useSyncExternalStore(groqKeyStore.subscribe, groqKeyStore.has);
  const auto = useSyncExternalStore(agentRoutines.subscribe, agentRoutines.enabled);
  const [items, setItems] = useState(last);
  const slot = Math.floor(useMinute() / 10);
  const generate = auto && (gemini || groq);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `slot` — тригер за часом
  useEffect(() => {
    if (readOnly) return;
    let alive = true;
    mutate("agent.suggest.get", { generate }).then(
      (r) => {
        last = (r as { items: Suggestion[] }).items;
        if (alive) setItems(last);
      },
      (e: unknown) => console.warn("workspace: could not get suggestions", e),
    );
    return () => {
      alive = false;
    };
  }, [readOnly, generate, slot]);
  const used = useCallback(
    (id: string) => {
      mutate("agent.suggest.click", { id }).catch((e: unknown) =>
        console.warn("workspace: could not log the suggestion", e),
      );
    },
    [mutate],
  );
  return { items, used };
}
