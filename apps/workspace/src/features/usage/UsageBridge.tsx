import { useEffect } from "react";
import { useWorkspace } from "../../shared/data";

/** Як часто дочитувати використання застосунків, поки застосунок на екрані. */
export const USAGE_POLL_MS = 5 * 60_000;

/**
 * Використання застосунків (W8j): імпорт при старті, поверненні в застосунок (зокрема з
 * системного екрана дозволу) і кожні 5 хв на екрані. Помилку показують «Звіт дня» й налаштування.
 */
export function UsageBridge() {
  const { usage } = useWorkspace();
  useEffect(() => {
    const sync = () => {
      if (document.visibilityState === "visible") void usage.sync();
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    const poll = setInterval(sync, USAGE_POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      clearInterval(poll);
    };
  }, [usage]);
  return null;
}
