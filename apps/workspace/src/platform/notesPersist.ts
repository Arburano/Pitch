import { type DirEntry, MemoryFs, type VaultFs } from "@study/vault";

/** Знімок сховища нотаток у браузері: файли (байти) і теки, шляхи абсолютні. */
export interface VaultSnapshot {
  version: 1;
  files: Record<string, Uint8Array>;
  dirs: string[];
}

/** Копія сховища між запусками (IndexedDB у браузері, пам'ять у тестах). */
export interface VaultSnapshotStore {
  /** `null` — збереженого сховища немає; помилка читання — виняток (не «порожнє»). */
  load(): Promise<VaultSnapshot | null>;
  save(snapshot: VaultSnapshot): Promise<void>;
}

export interface PersistedVault {
  fs: VaultFs;
  /** Записати відкладене збереження зараз (pagehide, тести). */
  flush(): Promise<void>;
  /** Час останнього запису файлу в цій вкладці (epoch мс); null — не писався з відкриття. */
  modifiedAt(path: string): Promise<number | null>;
}

/** Обійти ФС від `root` і зібрати знімок (файли й порожні теки теж). */
export async function snapshotOf(fs: VaultFs, root: string): Promise<VaultSnapshot> {
  const files: Record<string, Uint8Array> = {};
  const dirs: string[] = [root];
  const walk = async (dir: string): Promise<void> => {
    for (const e of await fs.list(dir)) {
      const p = `${dir === "/" ? "" : dir}/${e.name}`;
      if (e.isDir) {
        dirs.push(p);
        await walk(p);
      } else files[p] = await fs.readBytes(p);
    }
  };
  await walk(root);
  return { version: 1, files, dirs };
}

/** Перевірити, що збережене значення — знімок, а не щось чуже (інакше — виняток). */
export function asSnapshot(v: unknown): VaultSnapshot {
  if (
    v &&
    typeof v === "object" &&
    (v as VaultSnapshot).version === 1 &&
    Array.isArray((v as VaultSnapshot).dirs) &&
    typeof (v as VaultSnapshot).files === "object"
  ) {
    const s = v as VaultSnapshot;
    if (
      s.dirs.every((d) => typeof d === "string") &&
      Object.values(s.files).every((f) => f instanceof Uint8Array)
    )
      return s;
  }
  throw new Error("The saved notes vault is not readable");
}

/**
 * `MemoryFs` з копією в сховищі знімків: збереження через `delayMs` після останньої зміни
 * (як SQL-mock), примусово — `flush()`. `readOnly` — нічого не зберігає (друга вкладка).
 * Помилка збереження логується, зміни лишаються «брудними» й пишуться наступного разу.
 */
export async function createPersistedVault(
  store: VaultSnapshotStore | null,
  root: string,
  opts: {
    delayMs?: number;
    readOnly?: boolean;
    /** Заповнити порожнє сховище (демо) — викликається, лише якщо знімка ще немає. */
    seed?: (fs: MemoryFs) => Promise<void>;
  } = {},
): Promise<PersistedVault> {
  const delay = opts.delayMs ?? 150;
  const inner = new MemoryFs();
  const saved = store ? await store.load() : null;
  let dirty = false;
  if (saved) {
    for (const d of saved.dirs) await inner.mkdir(d);
    for (const [p, bytes] of Object.entries(saved.files)) await inner.seed(p, bytes);
  } else {
    await inner.mkdir(root);
    if (opts.seed) await opts.seed(inner);
    dirty = true;
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();
  const writeNow = (): Promise<void> => {
    if (!store || opts.readOnly || !dirty) return writing;
    dirty = false;
    writing = writing
      .then(async () => store.save(await snapshotOf(inner, root)))
      .catch((e: unknown) => {
        dirty = true;
        console.error("workspace: could not save the notes vault", e);
      });
    return writing;
  };
  const schedule = () => {
    dirty = true;
    if (!store || opts.readOnly) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void writeNow();
    }, delay);
  };
  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    return writeNow();
  };
  const changed =
    <A extends unknown[]>(op: (...args: A) => Promise<void>) =>
    async (...args: A) => {
      try {
        await op(...args);
      } finally {
        schedule();
      }
    };
  /** Часи змін лише в пам'яті: знімок їх не зберігає (демо). */
  const mtimes = new Map<string, number>();
  const touched =
    <A extends [string, ...unknown[]]>(op: (...args: A) => Promise<void>, at: 0 | 1 = 0) =>
    async (...args: A) => {
      await op(...args);
      mtimes.set(String(args[at]), Date.now());
    };

  const fs: VaultFs = {
    readText: (p) => inner.readText(p),
    readTextPrefix: (p, n) => inner.readTextPrefix(p, n),
    readBytes: (p) => inner.readBytes(p),
    writeText: touched(changed((p: string, c: string) => inner.writeText(p, c))),
    writeBytes: changed((p: string, c: Uint8Array) => inner.writeBytes(p, c)),
    rename: touched(
      changed((a: string, b: string) => inner.rename(a, b)),
      1,
    ),
    copy: changed((a: string, b: string) => inner.copy(a, b)),
    remove: changed((p: string, o?: { recursive?: boolean }) => inner.remove(p, o)),
    mkdir: changed((p: string) => inner.mkdir(p)),
    exists: (p) => inner.exists(p),
    list: (p): Promise<DirEntry[]> => inner.list(p),
    size: (p) => inner.size(p),
    sha256: (p) => inner.sha256(p),
  };
  if (!saved) await flush();
  return { fs, flush, modifiedAt: async (p) => mtimes.get(p) ?? null };
}
