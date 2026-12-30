import {
  type Decision,
  type DuplicateGroup,
  duplicateGroups,
  type FileRef,
  type IndexRecord,
  type IndexStore,
  kindOf,
  runIndex,
  safeQueue,
} from "@study/search";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { DockPlatform, Root, Saved } from "../platform";
import { agentHits } from "./find";
import { exportEntries, mergePeers, parsePeer, type Shown } from "./peers";

export type Status = "idle" | "working" | "waiting" | "paused" | "battery" | "error";

const RESCAN_MS = 10 * 60_000;
const REFRESH_MS = 700;
const BATTERY_KEY = "dock.pauseOnBattery";

interface Dock {
  platform: DockPlatform;
  ready: boolean;
  roots: Root[];
  records: IndexRecord[];
  /** Файли інших пристроїв, яких тут немає: видно лише в пошуку. */
  remote: Shown[];
  /** Спільна тека; `null` — вимкнено. */
  shared: string | null;
  setShared(path?: string | null): Promise<void>;
  groups: DuplicateGroup[];
  /** Чинні рішення: шлях → лишити чи видалити. */
  decisions: ReadonlyMap<string, Decision>;
  status: Status;
  /** Чому зупинилася індексація (для рядка стану). */
  problem: string;
  progress: { done: number; total: number };
  download: number | null;
  paused: boolean;
  pauseOnBattery: boolean;
  setPaused(on: boolean): void;
  setPauseOnBattery(on: boolean): void;
  addFolder(path?: string): Promise<void>;
  /** Телефон: чи є дозвіл на файли; на ПК завжди `true`. */
  access: boolean;
  /** Телефон: пошук відкритий — можна рахувати. */
  setSearching(on: boolean): void;
  /** Телефон: рахувати все зараз, не чекаючи пошуку. */
  computeAll(): void;
  /** Перечитує теки (після повернення з кошика). */
  rescan(): void;
  removeFolder(path: string): Promise<void>;
  decide(path: string, decision: Decision): Promise<void>;
  /** Скасовує останнє рішення. */
  undo(): Promise<void>;
  canUndo: boolean;
  emptyQueue(): Promise<{ spared: number; failed: number }>;
}

const DockContext = createContext<Dock | null>(null);

interface Battery extends EventTarget {
  charging: boolean;
}

function useOnBattery(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const nav = navigator as { getBattery?: () => Promise<Battery> };
    let battery: Battery | undefined;
    const update = () => setOn(battery ? !battery.charging : false);
    void nav.getBattery?.().then((b) => {
      battery = b;
      b.addEventListener("chargingchange", update);
      update();
    });
    return () => battery?.removeEventListener("chargingchange", update);
  }, []);
  return on;
}

export function DockProvider({
  platform,
  children,
}: {
  platform: DockPlatform;
  children: ReactNode;
}) {
  const { store, embedder } = platform;
  const index = useRef(new Map<string, IndexRecord>());
  const [indexed, setIndexed] = useState<IndexRecord[]>([]);
  const [roots, setRoots] = useState<Root[]>([]);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(new Map<string, Saved>());
  const [history, setHistory] = useState<string[]>([]);
  const [paused, setPaused] = useState(false);
  const [pauseOnBattery, setBatteryPref] = useState(
    // Телефон майже завжди від батареї, а рахує й так лише на запит — там типово не зупиняємо.
    () =>
      (globalThis.localStorage?.getItem(BATTERY_KEY) ?? (platform.phone ? "no" : "yes")) === "yes",
  );
  const [state, setState] = useState<{ status: Status; done: number; total: number }>({
    status: "idle",
    done: 0,
    total: 0,
  });
  const [download, setDownload] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const [found, setFound] = useState<FileRef[]>([]);
  const [round, setRound] = useState(0);
  const onBattery = useOnBattery();
  const [remote, setRemote] = useState<Shown[]>([]);
  const [shared, setSharedPath] = useState<string | null>(null);
  useEffect(() => void platform.sync.folder().then(setSharedPath), [platform]);
  const { phone } = platform;
  const [access, setAccess] = useState(() => phone?.granted() ?? true);
  const [searching, setSearching] = useState(false);
  const [asked, setAsked] = useState(false);
  const stopped = paused
    ? "paused"
    : pauseOnBattery && onBattery
      ? "battery"
      : phone && !searching && !asked
        ? "waiting"
        : null;

  useEffect(() => {
    if (!phone) return;
    // Дозвіл дають на системному екрані: перевіряємо, коли повернулися.
    const check = () => {
      setAccess(phone.granted());
      if (phone.granted()) setRound((n) => n + 1);
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [phone]);
  const running = useRef<Promise<void>>(Promise.resolve());

  const publish = useCallback(() => setIndexed([...index.current.values()]), []);

  useEffect(() => embedder.onDownload(setDownload), [embedder]);

  useEffect(() => {
    void (async () => {
      const [list, decisions, folders] = await Promise.all([
        store.list(),
        store.decisions(),
        platform.roots(),
      ]);
      index.current = new Map(list.map((r) => [r.path, r]));
      setSaved(decisions);
      setRoots(folders);
      publish();
      setReady(true);
    })();
  }, [platform, store, publish]);

  useEffect(() => {
    const timer = setInterval(() => setRound((n) => n + 1), RESCAN_MS);
    return () => clearInterval(timer);
  }, []);

  // Прохід індексації: сканує теки, рахує нове, далі хешує файли однакового розміру.
  // biome-ignore lint/correctness/useExhaustiveDependencies: roots і round перезапускають прохід
  useEffect(() => {
    if (!ready || !access) return;
    if (stopped) setState((s) => ({ ...s, status: stopped }));
    const abort = new AbortController();
    let published = 0;
    const refresh = (force = false) => {
      if (!force && Date.now() - published < REFRESH_MS) return;
      published = Date.now();
      publish();
    };
    const mirror: IndexStore = {
      list: async () => [...index.current.values()],
      async put(record) {
        await store.put(record);
        index.current.set(record.path, record);
        refresh();
      },
      async remove(path) {
        await store.remove(path);
        index.current.delete(path);
      },
    };
    const previous = running.current;
    running.current = (async () => {
      await previous;
      if (abort.signal.aborted) return;
      try {
        const { files, offline } = await platform.scan();
        setFound(files);
        // Пораховане іншим пристроєм беремо готовим — це дешево, тому навіть на паузі.
        const peers = (await platform.sync.read().catch(() => [])).flatMap(parsePeer);
        const merged = mergePeers(files, index.current, peers, embedder.model);
        for (const record of merged.adopt) await mirror.put(record);
        setRemote(merged.remote);
        refresh(true);
        // Зупинені: файли видно й шукаються за назвою, вміст почекає.
        if (stopped || abort.signal.aborted) return;
        // Записи з недоступного диска лишаються: інакше довелося б рахувати все заново.
        const away = [...index.current.values()].filter((r) =>
          offline.some((root) => r.path.startsWith(root)),
        );
        await runIndex([...files, ...away], mirror, embedder, {
          signal: abort.signal,
          onProgress: (p) => setState({ status: "working", done: p.done, total: p.total }),
        });
        const sizes = new Map<number, number>();
        for (const r of index.current.values()) sizes.set(r.size, (sizes.get(r.size) ?? 0) + 1);
        for (const r of [...index.current.values()]) {
          if (abort.signal.aborted) break;
          if (r.sha256 || r.size === 0 || (sizes.get(r.size) ?? 0) < 2) continue;
          if (offline.some((root) => r.path.startsWith(root))) continue;
          const sha256 = await platform.hash(r.path).catch(() => undefined);
          if (sha256) await mirror.put({ ...r, sha256 });
        }
        if (!abort.signal.aborted) setState((s) => ({ ...s, status: "idle" }));
      } catch (error) {
        console.error(error);
        setProblem(String(error instanceof Error ? error.message : error).slice(0, 160));
        if (!abort.signal.aborted) setState((s) => ({ ...s, status: "error" }));
      } finally {
        refresh(true);
        await exportEntries([...index.current.values()])
          .then((entries) => platform.sync.write(entries))
          .catch((error) => console.error(error));
      }
    })();
    return () => abort.abort();
  }, [ready, access, stopped, shared, roots, round, platform, store, embedder, publish]);

  // Файли видно одразу після сканування; поки не пораховані, шукаються лише за назвою.
  const records = useMemo(() => {
    const done = new Set(indexed.map((r) => r.path));
    const waiting = found
      .filter((f) => !done.has(f.path))
      .map((f): IndexRecord => ({ ...f, kind: kindOf(f.path), model: "", vectors: [] }));
    return [...indexed, ...waiting];
  }, [indexed, found]);

  // Агент Pitch: слухач один, а записи бере з посилання — щоб не пропустити запит між рендерами.
  const current = useRef(records);
  current.current = records;
  useEffect(() => {
    if (!ready) return;
    return platform.agent?.serve(async (query) => {
      const list = current.current;
      const vector = await embedder.query(query.query).catch(() => null);
      return {
        id: query.id,
        limit: query.limit,
        hits: agentHits(list, query, vector),
        indexed: list.filter((r) => r.vectors.length > 0).length,
        total: list.length,
      };
    });
  }, [ready, platform, embedder]);

  const groups = useMemo(() => duplicateGroups(records), [records]);

  const decisions = useMemo(() => {
    const current = new Map<string, Decision>();
    for (const r of records) {
      const s = saved.get(r.path);
      if (s && s.size === r.size && s.modified === r.modified) current.set(r.path, s.decision);
    }
    return current;
  }, [records, saved]);

  const save = useCallback(
    async (path: string, value: Saved | null) => {
      await store.decide(path, value);
      setSaved((old) => {
        const next = new Map(old);
        if (value) next.set(path, value);
        else next.delete(path);
        return next;
      });
    },
    [store],
  );

  const value: Dock = {
    platform,
    ready,
    roots,
    records,
    remote,
    shared,
    async setShared(path) {
      if (path === null) await platform.sync.off();
      else await platform.sync.pick(path);
      setSharedPath(await platform.sync.folder());
    },
    groups,
    decisions,
    status: state.status,
    problem,
    progress: state,
    download,
    paused,
    pauseOnBattery,
    setPaused: (on) => {
      setPaused(on);
      if (!on) setRound((n) => n + 1);
    },
    setPauseOnBattery: (on) => {
      globalThis.localStorage?.setItem(BATTERY_KEY, on ? "yes" : "no");
      setBatteryPref(on);
    },
    addFolder: async (path) => setRoots(await platform.addFolder(path)),
    access,
    setSearching,
    computeAll: () => setAsked(true),
    rescan: () => setRound((n) => n + 1),
    removeFolder: async (path) => setRoots(await platform.removeFolder(path)),
    async decide(path, decision) {
      const record = records.find((r) => r.path === path);
      if (!record) return;
      await save(path, { decision, size: record.size, modified: record.modified });
      setHistory((h) => [...h, path]);
    },
    async undo() {
      const path = history.at(-1);
      if (path === undefined) return;
      await save(path, null);
      setHistory((h) => h.slice(0, -1));
    },
    canUndo: history.length > 0,
    async emptyQueue() {
      const queued = records.filter((r) => decisions.get(r.path) === "delete").map((r) => r.path);
      const { remove, spared } = safeQueue(queued, groups);
      for (const path of spared) await save(path, null);
      const files = remove.flatMap((path) => {
        const r = records.find((x) => x.path === path);
        return r ? [{ path, size: r.size, modified: r.modified }] : [];
      });
      const failed = new Set(files.length ? await platform.trash(files) : []);
      for (const { path } of files) {
        if (failed.has(path)) continue;
        await store.remove(path);
        index.current.delete(path);
        await save(path, null);
      }
      setFound((list) => list.filter((f) => failed.has(f.path) || !remove.includes(f.path)));
      setHistory([]);
      publish();
      return { spared: spared.length, failed: failed.size };
    },
  };

  return <DockContext.Provider value={value}>{children}</DockContext.Provider>;
}

export function useDock(): Dock {
  const value = useContext(DockContext);
  if (!value) throw new Error("useDock must be used inside <DockProvider>");
  return value;
}
