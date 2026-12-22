import { useEffect, useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { useWorkspace } from "../../shared/data";
import { focusLabels, START_MS } from "../../shared/focusSync";

/** Поточна задача змінюється за часом, а служба може зникнути й без застосунку. */
const POLL_MS = 30_000;
/** Після зміни задач розклад доходить до шторки за ~300 мс (`NotifyBridge`). */
const AFTER_CHANGE_MS = 1_000;

/**
 * Блокування застосунків (W8k): передає налаштування плагіну при старті й зміні мови, перевіряє
 * службу при поверненні в застосунок (зокрема з «Спеціальних можливостей»), після змін задач і
 * кожні 30 с на екрані. Саме блокування працює в Kotlin без цього компонента.
 */
export function FocusBridge() {
  const { t } = useI18n();
  const { focus, version } = useWorkspace();
  const service = useSyncExternalStore(focus.subscribe, () => focus.get().service);
  useEffect(() => {
    void focus.start(focusLabels(t));
  }, [focus, t]);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") void focus.refresh();
    };
    document.addEventListener("visibilitychange", check);
    const poll = setInterval(check, POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", check);
      clearInterval(poll);
    };
  }, [focus]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version — тригер
  useEffect(() => {
    const id = setTimeout(() => void focus.refresh(), AFTER_CHANGE_MS);
    return () => clearTimeout(id);
  }, [focus, version]);
  useEffect(() => {
    if (service !== "starting") return;
    const id = setTimeout(() => void focus.refresh(), START_MS + 100);
    return () => clearTimeout(id);
  }, [focus, service]);
  return null;
}
