import type { ItemEntry, Project, Vault } from "@study/vault";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { openVault } from "../platform";

export type ArchiveState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; vault: Vault; entries: ItemEntry[]; projects: Project[]; mock: boolean };

interface ArchiveData {
  state: ArchiveState;
  /** Перечитати записи й теми (після збереження чи змін з іншого пристрою). */
  reload(): Promise<void>;
}

const Ctx = createContext<ArchiveData | null>(null);

/** Відкриває vault один раз і тримає записи й теми для всіх вкладок. */
export function ArchiveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ArchiveState>({ status: "loading" });

  const read = useCallback(async (vault: Vault, mock: boolean) => {
    const [entries, projects] = await Promise.all([vault.listItems(), vault.listProjects()]);
    setState({ status: "ready", vault, mock, entries, projects });
  }, []);

  useEffect(() => {
    openVault()
      .then(({ vault, mock }) => read(vault, mock))
      .catch((e: unknown) =>
        setState({ status: "error", message: e instanceof Error ? e.message : String(e) }),
      );
  }, [read]);

  const reload = useCallback(async () => {
    if (state.status === "ready") await read(state.vault, state.mock);
  }, [state, read]);

  return <Ctx.Provider value={{ state, reload }}>{children}</Ctx.Provider>;
}

export function useArchive(): ArchiveData {
  const v = useContext(Ctx);
  if (!v) throw new Error("useArchive must be used inside <ArchiveProvider>");
  return v;
}
