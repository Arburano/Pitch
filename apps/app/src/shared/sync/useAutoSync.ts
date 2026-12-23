import { type AutoSync, startAutoSync } from "@study/sync";
import { useEffect } from "react";
import { useSync } from "./syncStore";

let auto: AutoSync | undefined;

/** Записано навчання (перегляд, тренування): піде на сервер за хвилину тиші. */
export const activityLogged = () => auto?.changed();

/** Спільний розклад додатків (`startAutoSync`), поки застосунок відкритий. */
export function useAutoSync() {
  useEffect(() => {
    let stopped = false;
    const { load, syncNow, refreshPending } = useSync.getState();
    void load().then(() => {
      if (!stopped) auto = startAutoSync({ syncNow, refreshPending, getState: useSync.getState });
    });
    const onOnline = () => auto?.online();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      auto?.resumed();
      // Таймер міг не спрацювати, поки застосунок був схований.
      auto?.changed();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      auto?.stop();
      auto = undefined;
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}
