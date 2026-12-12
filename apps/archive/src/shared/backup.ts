import {
  BACKUP_LIMIT_APP,
  type BackupPlan,
  type BackupPolicy,
  BackupTooLargeError,
  backupName,
  isBackupDue,
  parseBackupPolicy,
  rotateBackups,
  type Vault,
  type VaultFs,
  zipInMemory,
} from "@study/vault";
import type { BackupHost } from "../platform";

/** Політика бекапу цього пристрою — у localStorage, ніколи не в `Inbox/` (DECISIONS: «Налаштування бекапу»). */
export const BACKUP_KEY = "archive.backup";
export const HOUR = 3_600_000;

export function readBackupPolicy(
  storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage,
): BackupPolicy {
  const raw = storage?.getItem(BACKUP_KEY) ?? null;
  if (raw === null) return parseBackupPolicy({});
  try {
    return parseBackupPolicy(JSON.parse(raw));
  } catch (e) {
    console.warn("Backup settings are not valid JSON, using defaults", e);
    return parseBackupPolicy({});
  }
}

export function writeBackupPolicy(
  policy: BackupPolicy,
  storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage,
): void {
  storage?.setItem(BACKUP_KEY, JSON.stringify(policy));
}

/** Чи пора автокопії: увімкнено і минув інтервал від останньої вдалої копії. */
export function shouldRunAuto(policy: BackupPolicy, now: Date): boolean {
  return policy.auto && isBackupDue(policy.lastBackupAt, policy.every, now);
}

/** Шлях у теці копій; роздільник — як у самій теці (Windows `\`). */
export function joinPath(dir: string, name: string): string {
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return dir.endsWith("/") || dir.endsWith("\\") ? `${dir}${name}` : `${dir}${sep}${name}`;
}

export interface BackupResult {
  /** Повний шлях копії (у браузері — ім'я скачаного файлу). */
  path: string;
  bytes: number;
  plan: BackupPlan;
  /** Старі копії, видалені ротацією. */
  deleted: string[];
  /** Час копії, UTC ISO — стає `lastBackupAt`. */
  at: string;
}

/**
 * Копія в теку політики (типова — `Documents/ShareArchive/Backups`) потоково через `host.io`,
 * ім'я з секундами як у CLI, потім ротація `keep`. Помилка ротації не скасовує вдалу копію.
 */
export async function backupToFolder(
  vault: Pick<Vault, "writeBackup">,
  host: BackupHost,
  policy: BackupPolicy,
  now: Date,
  onProgress?: (done: number, total: number) => void,
): Promise<BackupResult> {
  const folder = policy.folder ? await host.allowDir(policy.folder) : await host.defaultDir();
  const path = joinPath(folder, backupName(now, { seconds: true }));
  const { bytes, plan } = await vault.writeBackup(host.io, path, policy, {
    now,
    ...(onProgress ? { onProgress } : {}),
  });
  const deleted: string[] = [];
  try {
    const names = (await host.list(folder)).map((f) => f.name);
    for (const name of rotateBackups(names, policy.keep)) {
      await host.remove(joinPath(folder, name));
      deleted.push(name);
    }
  } catch (e) {
    console.error("Could not remove old backups", e);
  }
  return { path, bytes, plan, deleted, at: now.toISOString() };
}

/**
 * Браузер (mock): копія за політикою збирається в пам'яті й віддається як скачаний файл.
 * `null` — користувач скасував збереження.
 */
export async function downloadBackup(
  vault: Pick<Vault, "planBackup" | "root">,
  fs: VaultFs,
  save: (name: string, data: Uint8Array) => Promise<boolean>,
  policy: BackupPolicy,
  now: Date,
): Promise<BackupResult | null> {
  const plan = await vault.planBackup(policy, now);
  if (plan.tooLarge) throw new BackupTooLargeError(plan.tooLarge.total, plan.tooLarge.limit);
  const zip = await zipInMemory(fs, vault.root, plan.files, BACKUP_LIMIT_APP);
  const name = backupName(now, { seconds: true });
  if (!(await save(name, zip))) return null;
  return { path: name, bytes: zip.length, plan, deleted: [], at: now.toISOString() };
}

/** Одна копія чи відновлення за раз — і ручні, і автоматичні. */
export class BackupLock {
  private running = false;

  get busy(): boolean {
    return this.running;
  }

  /** `null` — вже щось робиться, нова робота не запускалась. */
  async run<T>(job: () => Promise<T>): Promise<T | null> {
    if (this.running) return null;
    this.running = true;
    try {
      return await job();
    } finally {
      this.running = false;
    }
  }
}

export interface AutoBackupOptions {
  lock: BackupLock;
  /** Актуальна політика на момент перевірки. */
  policy(): BackupPolicy;
  /** Сама копія (з ротацією й записом `lastBackupAt`); помилки — в `onError`. */
  backup(policy: BackupPolicy, now: Date): Promise<void>;
  onError(e: unknown): void;
  now?: () => Date;
  everyMs?: number;
}

/**
 * Автокопія, поки додаток відкритий: перевірка одразу й далі раз на `everyMs` (година).
 * Копія робиться, якщо `shouldRunAuto`; дві копії одночасно не йдуть. Повертає функцію зупинки.
 */
export function startAutoBackup(options: AutoBackupOptions): () => void {
  const now = options.now ?? (() => new Date());
  const tick = async () => {
    const at = now();
    const policy = options.policy();
    if (!shouldRunAuto(policy, at) || options.lock.busy) return;
    try {
      await options.lock.run(() => options.backup(policy, at));
    } catch (e) {
      options.onError(e);
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), options.everyMs ?? HOUR);
  return () => clearInterval(timer);
}
