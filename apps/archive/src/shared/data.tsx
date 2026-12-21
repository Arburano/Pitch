import type { PullResult } from "@study/inbox";
import {
  BackupFormatError,
  type BackupPolicy,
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
  BackupLock,
  type BackupResult,
  backupToFolder,
  downloadBackup,
  readBackupPolicy,
  startAutoBackup,
  writeBackupPolicy,
} from "./backup";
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

/** Копії: чи йде зараз (з прогресом за файлами) і чим закінчилась остання автокопія. */
export interface BackupActivity {
  running: "backup" | "restore" | null;
  progress: { done: number; total: number } | null;
  /** Помилка останньої автокопії (тихе попередження в налаштуваннях); `null` — усе гаразд. */
  autoError: unknown;
}

/** Запис, над яким конвеєр працює зараз. Окремий контекст: відсотки змінюються часто. */
export interface CurrentStep {
  id: string;
  step: string;
  /** Працює yt-dlp (його можна зупинити): 0–100, `-1` — відсоток невідомий. */
  percent?: number;
}

const CurrentCtx = createContext<CurrentStep | null>(null);

export const useCurrentStep = (): CurrentStep | null => useContext(CurrentCtx);

/** Як часто перевіряти, чи з'явився Wi-Fi, поки відео його чекають. */
const WIFI_CHECK_MS = 5 * 60_000;

interface ArchiveData {
  state: ArchiveState;
  prefs: Prefs;
  setPrefs(p: Prefs): void;
  activity: Activity;
  /** Політика бекапу цього пристрою (localStorage `archive.backup`). */
  backupPolicy: BackupPolicy;
  setBackupPolicy(p: BackupPolicy): void;
  backup: BackupActivity;
  /**
   * Копія зараз: у Tauri — у теку політики з ротацією, у браузері — скачати файл.
   * `"busy"` — уже йде копія чи відновлення, `null` — збереження скасовано. Помилки кидає.
   */
  createBackup(): Promise<BackupResult | "busy" | null>;
  /** Відновлення з обраного `.zip`; кількість доданих записів, `null` — скасовано, `"busy"` — зайнято. */
  restoreBackup(): Promise<number | "busy" | null>;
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
  /** «Завантажити відео» / «Завантажити зараз»: попри режим відео і мобільну мережу. */
  downloadVideo(id: string): Promise<void>;
  /** Зупинити yt-dlp: запис лишається «скасовано» до ручного повтору. */
  cancelDownload(): Promise<void>;
  /** Мережа платна (мобільні дані): відео чекають Wi-Fi. */
  metered: boolean;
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
  const [current, setCurrent] = useState<CurrentStep | null>(null);
  const [metered, setMetered] = useState(false);
  const meteredRef = useRef(false);
  const forced = useRef(new Set<string>()).current;
  const busy = useRef(false);
  const [backupPolicy, setBackupPolicyState] = useState<BackupPolicy>(() => readBackupPolicy());
  const policyRef = useRef(backupPolicy);
  const [backup, setBackup] = useState<BackupActivity>({
    running: null,
    progress: null,
    autoError: null,
  });
  const lock = useRef(new BackupLock()).current;
  const stopAuto = useRef<(() => void) | null>(null);
  /** Запит обробки, що прийшов, поки йшов інший прохід: виконається одразу після нього. */
  const rerun = useRef(false);
  const ready = state.status === "ready" ? state : null;
  const readyRef = useRef(ready);
  readyRef.current = ready;

  const saveBackupPolicy = useCallback((p: BackupPolicy) => {
    policyRef.current = p;
    writeBackupPolicy(p);
    setBackupPolicyState(p);
  }, []);

  /** Копія в теку (Tauri) чи скачування (mock); після успіху — `lastBackupAt`. Викликати під `lock`. */
  const writeBackupNow = useCallback(
    async (ctx: { vault: Vault; platform: ArchivePlatform }, policy: BackupPolicy, now: Date) => {
      setBackup((b) => ({ ...b, running: "backup", progress: null }));
      try {
        const host = ctx.platform.backups;
        const r = host
          ? await backupToFolder(ctx.vault, host, policy, now, (done, total) =>
              setBackup((b) => ({ ...b, progress: { done, total } })),
            )
          : await downloadBackup(ctx.vault, ctx.platform.fs, ctx.platform.saveBackup, policy, now);
        if (r) {
          saveBackupPolicy({ ...policyRef.current, lastBackupAt: r.at });
          setBackup((b) => ({ ...b, autoError: null }));
        }
        return r;
      } finally {
        setBackup((b) => ({ ...b, running: null, progress: null }));
      }
    },
    [saveBackupPolicy],
  );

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

  const checkNetwork = useCallback(async (platform: ArchivePlatform) => {
    const now = await platform.downloader.isMetered().catch((e: unknown) => {
      console.error("Could not read the network state", e);
      return false;
    });
    meteredRef.current = now;
    setMetered(now);
    return now;
  }, []);

  /** Перечитати один запис: стан кроку видно одразу, а не після всього проходу. */
  const refreshEntry = useCallback(async (vault: Vault, id: string) => {
    const entry = await vault.readEntry(id);
    if (!entry) return;
    setState((s) =>
      s.status === "ready"
        ? { ...s, entries: s.entries.map((e) => (e.item.id === id ? entry : e)) }
        : s,
    );
  }, []);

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
          await checkNetwork(ctx.platform);
          const r = await processAll(ctx.platform, ctx.vault, p, {
            forced,
            onStart: (step, id) => setCurrent({ id, step }),
            onProgress: (id, value) => {
              const percent = Math.round(value);
              setCurrent((c) => (c?.id !== id || c.percent === percent ? c : { ...c, percent }));
            },
            onDone: (step, id) => {
              if (step === "fetch") forced.delete(id);
              setCurrent(null);
              void refreshEntry(ctx.vault, id).catch((e: unknown) => console.error(e));
            },
          })
            .then(summarizeProcess)
            .catch((e: unknown) => ({ kind: "error" as const, message: message(e) }));
          setActivity((a) => ({ ...a, process: r }));
        }
        await read(ctx.vault, ctx.platform, ctx.mock);
      } finally {
        busy.current = false;
        setCurrent(null);
        setActivity((a) => ({ ...a, running: null }));
      }
      if (rerun.current) {
        rerun.current = false;
        await runRef.current?.("process", ctx, p);
      }
    },
    [read, checkNetwork, refreshEntry, forced],
  );

  runRef.current = run;

  // Відео чекають Wi-Fi: щойно мережа перестала бути платною — обробити.
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const platform = ready?.platform;
  useEffect(() => {
    if (!platform || !metered) return;
    const check = async () => {
      const ctx = readyRef.current;
      if (!ctx || !meteredRef.current || (await checkNetwork(platform))) return;
      if (prefsRef.current.autoProcess) await runRef.current?.("process", ctx, prefsRef.current);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    const timer = setInterval(() => void check(), WIFI_CHECK_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [platform, metered, checkNetwork]);

  // Запуск: відкрити vault, забрати пости з бота і (якщо ввімкнено) обробити нове.
  // biome-ignore lint/correctness/useExhaustiveDependencies: лише при першому показі
  useEffect(() => {
    let alive = true;
    void (async () => {
      const ctx = await open();
      if (ctx) await checkNetwork(ctx.platform);
      if (!ctx || ctx.mock) return;
      // Автокопія: перевірка при старті й щогодини, поки додаток відкритий.
      if (alive && ctx.platform.backups)
        stopAuto.current = startAutoBackup({
          lock,
          policy: () => policyRef.current,
          backup: async (policy, now) => {
            await writeBackupNow(readyRef.current ?? ctx, policy, now);
          },
          onError: (e) => {
            console.error("Auto backup failed", e);
            setBackup((b) => ({ ...b, autoError: e }));
          },
        });
      await run("telegram", ctx, prefs);
      if (prefs.autoProcess) await run("process", ctx, prefs);
    })();
    return () => {
      alive = false;
      stopAuto.current?.();
      stopAuto.current = null;
    };
  }, []);

  const value: ArchiveData = {
    state,
    prefs,
    activity,
    setPrefs(p) {
      writePrefs(p);
      setPrefsState(p);
    },
    backupPolicy,
    setBackupPolicy: saveBackupPolicy,
    backup,
    createBackup: async () => {
      if (!ready) return null;
      const r = await lock.run(async () => ({
        result: await writeBackupNow(ready, policyRef.current, new Date()),
      }));
      return r === null ? "busy" : r.result;
    },
    restoreBackup: async () => {
      if (!ready) return null;
      const r = await lock.run(async () => {
        setBackup((b) => ({ ...b, running: "restore" }));
        try {
          const host = ready.platform.backups;
          let count: number | null;
          if (host) {
            const path = await host.pickZip();
            count = path === null ? null : await ready.vault.restoreBackupFrom(host.io, path);
          } else {
            const zip = await ready.platform.pickBackup();
            count = zip === null ? null : await ready.vault.restoreBackup(zip);
          }
          if (count !== null) await reload();
          return { count };
        } finally {
          setBackup((b) => ({ ...b, running: null }));
        }
      });
      return r === null ? "busy" : r.count;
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
    downloadVideo: async (id) => {
      if (!ready) return;
      forced.add(id);
      await value.retry(id, "fetch");
    },
    cancelDownload: async () => {
      await ready?.platform.downloader.cancel();
    },
    metered,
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

  return (
    <Ctx.Provider value={value}>
      <CurrentCtx.Provider value={current}>{children}</CurrentCtx.Provider>
    </Ctx.Provider>
  );
}

export function useArchive(): ArchiveData {
  const v = useContext(Ctx);
  if (!v) throw new Error("useArchive must be used inside <ArchiveProvider>");
  return v;
}
