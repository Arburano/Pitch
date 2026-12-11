import type { ItemEntry, Vault } from "@study/vault";
import { useCallback, useEffect, useState } from "react";
import { openVault } from "../../platform";

export type InboxState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; vault: Vault; entries: ItemEntry[]; mock: boolean };

/** Відкриває vault і тримає стрічку; `reload` — після збереження чи зміни з іншого пристрою. */
export function useInbox() {
  const [state, setState] = useState<InboxState>({ status: "loading" });

  const load = useCallback(async () => {
    try {
      const { vault, mock } = await openVault();
      setState({ status: "ready", vault, mock, entries: await vault.listItems() });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const reload = useCallback(async () => {
    if (state.status !== "ready") return;
    setState({ ...state, entries: await state.vault.listItems() });
  }, [state]);

  return { state, reload };
}
