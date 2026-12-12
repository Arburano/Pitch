import type { PullResult } from "@study/inbox";
import {
  BackupFormatError,
  BackupTooLargeError,
  type ItemEntry,
  type Project,
  type Vault,
} from "@study/vault";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { TFunction } from "../i18n";
import { type ArchivePlatform, openVault } from "../platform";
import {
  acceptTopicSuggestion,
  dismissTopicSuggestions,
  type Prefs,
  type ProcessSummary,
  processAll,
  pullFromTelegram,
  readPrefs,
  resetRetries,
  summarizeItem,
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
  /** Закладка запису. */
  setPinned(id: string, pinned: boolean): Promise<void>;
  /** Замінити теми запису. */
  setTopics(id: string, projectIds: string[]): Promise<void>;
  /** Прийняти пропозицію AI: тема стає вибором користувача, `classify` → `done`. */
  acceptSuggestion(id: string, topicId: string): Promise<void>;
  /** Відхилити пропозиції AI: `candidates` очищено, `classify` → `skipped`. */
  dismissSuggestions(id: string): Promise<void>;
  /** Перенести запис у кошик. */
  deleteItem(id: string): Promise<void>;
  /** Повторити крок: стан → `pending`, лічильник спроб скинуто, обробка запускається. */
  retry(id: string, step: string): Promise<void>;
  /** AI-підсумок одного запису примусово; кидає `PrivateItem` для приватних тем. */
  summarize(id: string): Promise<void>;
  /** Тека архіву змінилась: відкрити vault заново. */
  reopen(): Promise<void>;
}

const Ctx = createContext<ArchiveData | null>(null);

/** Помилка для людини: відомі причини — локалізованим текстом, решта — загальне повідомлення (деталі в журналі). */
export function errorText(t: TFunction, e: unknown): string {
  if (e instanceof BackupFormatError) return t("error.notBackup");
  if (e instanceof BackupTooLargeError) return t("error.backupTooBig");
  console.error(e);
  return t("error.generic");
}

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
  /** Запит обробки, що прийшов, поки йшов інший прохід: виконається одразу після нього. */
  const rerun = useRef(false);
  const ready = state.status === "ready" ? state : null;

  const read = useCallback(async (vault: Vault, platform: ArchivePlatform, mock: boolean) => {
    const [entries, projects] = await Promise.all([vault.listItems(), vault.listProjects()]);
    setState({ status: "ready", vault, platform, mock, entries, projects });
  }, []);

  const open = useCallback(async () => {
    try {
      const { vault, mock, platform } = await openVault();
      // Кошик очищається при відкритті архіву, а не за таймером; помилка не блокує запуск, але не ховається.
      await vault.purgeExpiredTrash().catch((e: unknown) => {
        console.error("Could not purge the expired trash", e);
      });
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

  type RunCtx = { vault: Vault; platform: ArchivePlatform; mock: boolean };
  const runRef = useRef<
    ((kind: "process" | "telegram", ctx: RunCtx, p: Prefs) => Promise<void>) | null
  >(null);

  /** Один фоновий запуск за раз; після нього стрічка перечитується. */
  const run = useCallback(
    async (
      kind: "process" | "telegram",
      ctx: { vault: Vault; platform: ArchivePlatform; mock: boolean },
      p: Prefs,
    ) => {
      if (busy.current) {
        if (kind === "process") rerun.current = true;
        return;
      }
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
      if (rerun.current) {
        rerun.current = false;
        await runRef.current?.("process", ctx, p);
      }
    },
    [read],
  );

  runRef.current = run;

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
    setPinned: async (id, pinned) => {
      if (!ready) return;
      await ready.vault.setPinned(id, pinned);
      await reload();
    },
    setTopics: async (id, projectIds) => {
      if (!ready) return;
      await ready.vault.setProjects(id, projectIds);
      await reload();
    },
    acceptSuggestion: async (id, topicId) => {
      if (!ready) return;
      await acceptTopicSuggestion(ready.vault, id, topicId);
      await reload();
    },
    dismissSuggestions: async (id) => {
      if (!ready) return;
      await dismissTopicSuggestions(ready.vault, id);
      await reload();
    },
    deleteItem: async (id) => {
      if (!ready) return;
      await ready.vault.deleteItem(id);
      await reload();
    },
    retry: async (id, step) => {
      if (!ready) return;
      await ready.vault.setStep(id, step, "pending");
      resetRetries(step, id);
      await reload();
      await run("process", ready, prefs);
    },
    summarize: async (id) => {
      if (!ready) return;
      try {
        await summarizeItem(ready.platform, ready.vault, prefs, id);
      } finally {
        await reload();
      }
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
