import type { PullResult } from "@study/inbox";
import type { ItemEntry, Project, Vault } from "@study/vault";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { type ArchivePlatform, openVault } from "../platform";
import {
  type Prefs,
  type ProcessSummary,
  processAll,
  pullFromTelegram,
  readPrefs,
  summarizeProcess,
  writePrefs,
} from "./processing";

export type ArchiveState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      vault: Vault;
      platform: ArchivePlatform;
      entries: ItemEntry[];
      projects: Project[];
      mock: boolean;
    };

/** Що зараз робиться у фоні і чим закінчилось востаннє. */
export interface Activity {
  running: "process" | "telegram" | null;
  process: ProcessSummary | { kind: "error"; message: string } | null;
  telegram: PullResult | { error: string } | null;
}

interface ArchiveData {
  state: ArchiveState;
  prefs: Prefs;
  setPrefs(p: Prefs): void;
  activity: Activity;
  /** Перечитати записи й теми (після збереження чи змін з іншого пристрою). */
  reload(): Promise<void>;
  /** Обробити записи зараз (сторінки → Gemini). */
  process(): Promise<void>;
  /** Забрати пости з Telegram-бота, якщо його налаштовано. */
  pullTelegram(): Promise<void>;
  /** Після збереження запису: перечитати і, якщо ввімкнено, обробити. */
  saved(): Promise<void>;
  /** Тека архіву змінилась: відкрити vault заново. */
  reopen(): Promise<void>;
}

const Ctx = createContext<ArchiveData | null>(null);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Відкриває vault один раз і тримає записи, теми, налаштування й фонову обробку для всіх вкладок. */
export function ArchiveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ArchiveState>({ status: "loading" });
  const [prefs, setPrefsState] = useState<Prefs>(() => readPrefs());
  const [activity, setActivity] = useState<Activity>({
    running: null,
    process: null,
    telegram: null,
  });
  const busy = useRef(false);
  const ready = state.status === "ready" ? state : null;

  const read = useCallback(async (vault: Vault, platform: ArchivePlatform, mock: boolean) => {
    const [entries, projects] = await Promise.all([vault.listItems(), vault.listProjects()]);
    setState({ status: "ready", vault, platform, mock, entries, projects });
  }, []);

  const open = useCallback(async () => {
    try {
      const { vault, mock, platform } = await openVault();
      await read(vault, platform, mock);
      return { vault, platform, mock };
    } catch (e) {
      setState({ status: "error", message: message(e) });
      return null;
    }
  }, [read]);

  const reload = useCallback(async () => {
    if (ready) await read(ready.vault, ready.platform, ready.mock);
  }, [ready, read]);

  /** Один фоновий запуск за раз; після нього стрічка перечитується. */
  const run = useCallback(
    async (
      kind: "process" | "telegram",
      ctx: { vault: Vault; platform: ArchivePlatform; mock: boolean },
      p: Prefs,
    ) => {
      if (busy.current) return;
      busy.current = true;
      setActivity((a) => ({ ...a, running: kind }));
      try {
        if (kind === "telegram") {
          const r = await pullFromTelegram(ctx.platform, ctx.vault).catch((e: unknown) => ({
            error: message(e),
          }));
          setActivity((a) => ({ ...a, telegram: r }));
        } else {
          const r = await processAll(ctx.platform, ctx.vault, p)
            .then(summarizeProcess)
            .catch((e: unknown) => ({ kind: "error" as const, message: message(e) }));
          setActivity((a) => ({ ...a, process: r }));
        }
        await read(ctx.vault, ctx.platform, ctx.mock);
      } finally {
        busy.current = false;
        setActivity((a) => ({ ...a, running: null }));
      }
    },
    [read],
  );

  // Запуск: відкрити vault, забрати пости з бота і (якщо ввімкнено) обробити нове.
  // biome-ignore lint/correctness/useExhaustiveDependencies: лише при першому показі
  useEffect(() => {
    void (async () => {
      const ctx = await open();
      if (!ctx || ctx.mock) return;
      await run("telegram", ctx, prefs);
      if (prefs.autoProcess) await run("process", ctx, prefs);
    })();
  }, []);

  const value: ArchiveData = {
    state,
    prefs,
    activity,
    setPrefs(p) {
      writePrefs(p);
      setPrefsState(p);
    },
    reload,
    process: async () => {
      if (ready) await run("process", ready, prefs);
    },
    pullTelegram: async () => {
      if (ready) await run("telegram", ready, prefs);
    },
    saved: async () => {
      await reload();
      if (ready && prefs.autoProcess && !ready.mock) await run("process", ready, prefs);
    },
    reopen: async () => {
      setState({ status: "loading" });
      await open();
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useArchive(): ArchiveData {
  const v = useContext(Ctx);
  if (!v) throw new Error("useArchive must be used inside <ArchiveProvider>");
  return v;
}
