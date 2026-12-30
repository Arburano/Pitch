import { useEffect, useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { geminiKeyStore, groqKeyStore } from "../../shared/agentHost";
import { agentRoutines, routinesDue } from "../../shared/agentRoutines";
import { useWorkspace } from "../../shared/data";
import { useMinute } from "../../shared/minute";

/**
 * Проактивність агента, поки застосунок відкрито: уночі (або при першому запуску дня) оновлює
 * пам'ять, зранку пише фокус дня. Раз на день; без ключа (демо) нічого не робить.
 */
export function RoutinesBridge() {
  const { t } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const enabled = useSyncExternalStore(agentRoutines.subscribe, agentRoutines.enabled);
  const gemini = useSyncExternalStore(geminiKeyStore.subscribe, geminiKeyStore.has);
  const groq = useSyncExternalStore(groqKeyStore.subscribe, groqKeyStore.has);
  // Перевірка раз на 10 хвилин: команди самі знають, чи вже робили це сьогодні.
  const slot = Math.floor(useMinute() / 10);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `slot` — тригер за часом
  useEffect(() => {
    if (!enabled || readOnly || !(gemini || groq)) return;
    const due = routinesDue(new Date().getHours());
    void (async () => {
      try {
        if (due.memory) {
          await mutate("agent.memory.update", {});
          await mutate("agent.suggest.digest", {});
        }
        if (!due.morning) return;
        const r = (await mutate("agent.proactive.morning", {
          threadTitle: t("routines.morningThread"),
        })) as { posted: boolean; threadId?: string };
        const threadId = r.posted ? r.threadId : undefined;
        if (threadId) {
          agent.notice(t("routines.morningThread"), {
            label: t("evening.open"),
            ttl: 12_000,
            run: () => agent.open(threadId),
          });
        }
      } catch (e) {
        console.warn("workspace: the agent routine failed", e);
      }
    })();
  }, [enabled, readOnly, gemini, groq, slot]);
  return null;
}
