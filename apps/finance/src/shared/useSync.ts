import { useSyncExternalStore } from "react";
import { useFinance } from "./data";
import type { SyncState } from "./sync";

/** Стан синхронізації (контролер створюється на старті в `data.tsx`). */
export function useSyncState(): SyncState {
  const { sync } = useFinance();
  return useSyncExternalStore(sync.subscribe, sync.getState, sync.getState);
}
