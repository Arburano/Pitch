import { type AutoSync, startAutoSync } from "@study/sync";
import { useEffect, useRef } from "react";
import { useWorkspace } from "../../shared/data";

/** Синхронізація без кнопки (коли саме — `@study/sync`, autoSync.ts). */
export function SyncBridge() {
  const { sync, version } = useWorkspace();
  const auto = useRef<AutoSync | null>(null);
  useEffect(() => {
    const a = startAutoSync(sync);
    auto.current = a;
    const visible = () => {
      if (document.visibilityState === "visible") a.resumed();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", a.online);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", a.online);
      auto.current = null;
      a.stop();
    };
  }, [sync]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version — тригер
  useEffect(() => auto.current?.changed(), [version]);
  return null;
}
