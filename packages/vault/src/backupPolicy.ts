import { z } from "zod";
import { listBackupFiles } from "./backupIo";
import type { VaultFs } from "./fs";
import type { ItemEntry } from "./item";
import type { Project } from "./project";

/** Ключ правила для записів без теми. */
export const NO_TOPIC = "__none__";

export const BACKUP_EVERY = ["1d", "3d", "7d", "30d"] as const;
export type BackupEvery = (typeof BACKUP_EVERY)[number];
export const BACKUP_KEEP = [1, 3, 5, 10, 0] as const;
/** Скільки копій зберігати в теці; `0` — усі. */
export type BackupKeep = (typeof BACKUP_KEEP)[number];

export interface TopicBackupRule {
  include: boolean;
  /** Найбільший сумарний розмір записів теми в копії; `null` — без ліміту. */
  limitBytes: number | null;
  /** Лише записи, створені за останні N днів; `null` — увесь час. */
  periodDays: number | null;
}

/**
 * Політика бекапу пристрою (docs/port/DECISIONS.md, «Налаштування бекапу»). Живе поза `Inbox/`:
 * у додатку — `Prefs`, у CLI — розділ `backup` у `~/.config/lifeos/config.json`.
 */
export interface BackupPolicy {
  /** Тека для копій поза `Inbox/`; немає — типова тека платформи (`Documents/ShareArchive/Backups`). */
  folder?: string;
  auto: boolean;
  every: BackupEvery;
  keep: BackupKeep;
  /** Найбільший розмір однієї копії; `null` — без ліміту. */
  maxBytes: number | null;
  /** Правила за id теми або `__none__`; теми без правила — повністю, без ліміту. */
  topics: Record<string, TopicBackupRule>;
  /** Час останньої вдалої копії, UTC ISO. */
  lastBackupAt?: string;
}

export const DEFAULT_TOPIC_RULE: TopicBackupRule = {
  include: true,
  limitBytes: null,
  periodDays: null,
};

export const DEFAULT_BACKUP_POLICY: BackupPolicy = {
  auto: false,
  every: "7d",
  keep: 5,
  maxBytes: null,
  topics: {},
};

const positiveOrNull = z.number().positive().nullable();

const topicRuleSchema = z.object({
  include: z.boolean().catch(DEFAULT_TOPIC_RULE.include),
  limitBytes: positiveOrNull.catch(DEFAULT_TOPIC_RULE.limitBytes),
  periodDays: positiveOrNull.catch(DEFAULT_TOPIC_RULE.periodDays),
});

/** Схема з `catch` на кожному полі: старий чи частковий JSON дає типові значення, а не помилку. */
export const backupPolicySchema = z.object({
  folder: z.string().min(1).optional().catch(undefined),
  auto: z.boolean().catch(DEFAULT_BACKUP_POLICY.auto),
  every: z.enum(BACKUP_EVERY).catch(DEFAULT_BACKUP_POLICY.every),
  keep: z
    .union(BACKUP_KEEP.map((k) => z.literal(k)) as [z.ZodLiteral<BackupKeep>])
    .catch(DEFAULT_BACKUP_POLICY.keep),
  maxBytes: positiveOrNull.catch(DEFAULT_BACKUP_POLICY.maxBytes),
  topics: z
    .preprocess(
      (v) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(
              Object.entries(v).filter(([, r]) => r && typeof r === "object" && !Array.isArray(r)),
            )
          : {},
      z.record(z.string(), topicRuleSchema),
    )
    .catch({}),
  lastBackupAt: z
    .string()
    .refine((s) => !Number.isNaN(Date.parse(s)))
    .optional()
    .catch(undefined),
});

/** Політика з будь-якого JSON (немає, старий, частковий, зламаний) — ніколи не кидає. */
export function parseBackupPolicy(raw: unknown): BackupPolicy {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const p = backupPolicySchema.parse(source);
  const out: BackupPolicy = {
    auto: p.auto,
    every: p.every,
    keep: p.keep,
    maxBytes: p.maxBytes,
    topics: p.topics,
  };
  if (p.folder !== undefined) out.folder = p.folder;
  if (p.lastBackupAt !== undefined) out.lastBackupAt = p.lastBackupAt;
  return out;
}

export function topicRule(policy: BackupPolicy, topicId: string): TopicBackupRule {
  return policy.topics[topicId] ?? DEFAULT_TOPIC_RULE;
}

const DAY = 86_400_000;
const EVERY_DAYS: Record<BackupEvery, number> = { "1d": 1, "3d": 3, "7d": 7, "30d": 30 };

/** Чи минув інтервал `every` від останньої копії (немає / зламаний час — так). */
export function isBackupDue(
  lastAt: string | null | undefined,
  every: BackupEvery,
  now: Date,
): boolean {
  if (!lastAt) return true;
  const last = Date.parse(lastAt);
  if (Number.isNaN(last)) return true;
  return now.getTime() - last >= EVERY_DAYS[every] * DAY;
}

const BACKUP_FILE = /^share-archive-(\d{8})-(\d{4}(?:\d{2})?)(?:-(\d+))?\.zip$/;

/** Які копії видалити, щоб лишилось `keep` найновіших (`0` — нічого); найстаріші першими. Чужі файли не чіпає. */
export function rotateBackups(names: string[], keep: BackupKeep): string[] {
  if (keep === 0) return [];
  const ours = names
    .map((name) => ({ name, m: BACKUP_FILE.exec(name) }))
    .filter((x): x is { name: string; m: RegExpExecArray } => x.m !== null)
    .map(({ name, m }) => ({
      name,
      key: `${m[1]}${(m[2] ?? "").padEnd(6, "0")}`,
      n: Number(m[3] ?? 0),
    }))
    .sort((a, b) => a.key.localeCompare(b.key) || a.n - b.n || a.name.localeCompare(b.name));
  return ours.slice(0, Math.max(0, ours.length - keep)).map((x) => x.name);
}

export interface BackupPlan {
  /** Шляхи відносно `Inbox/`, posix. */
  files: string[];
  totalBytes: number;
  /** Записи, що не потрапили в копію, за темою, в ліміт якої рахуються (основна або перша). */
  skipped: { topicId: string; items: number; bytes: number }[];
  /** Копія більша за `policy.maxBytes`. */
  tooLarge?: { total: number; limit: number };
}

const ITEM_DIR = /^items\/[^/]+\/[^/]+\/[^/]+/;

/** Основна тема першою, далі решта в порядку `item.json`. */
function topicsOf(entry: ItemEntry, known: Set<string>): string[] {
  const raw = Array.isArray(entry.item.json.projects) ? entry.item.json.projects : [];
  const refs = raw
    .map((p) => (p && typeof p === "object" ? (p as { id?: unknown; primary?: unknown }) : {}))
    .filter((p): p is { id: string; primary?: unknown } => typeof p.id === "string")
    .filter((p) => known.has(p.id));
  const ids = [
    ...refs.filter((p) => p.primary === true).map((p) => p.id),
    ...refs.map((p) => p.id),
  ];
  const unique = [...new Set(ids)];
  return unique.length > 0 ? unique : [NO_TOPIC];
}

/**
 * Які файли йдуть у копію за політикою. Завжди: усе поза `items/` (`projects/`, `sources/`,
 * `boards/`, кошик `trash/`, `.stignore`) і теки записів, яких немає в `entries`. Записи — від нових
 * до старих: запис береться, якщо його бере хоч одна тема (`include` і в межах `periodDays`), і
 * рахується в ліміт основної (або першої такої) теми; щойно запис не вміщається в ліміт теми,
 * старіші записи цієї теми теж не беруться. Без `*.tmp`, `*.partial`, `.cache/`.
 */
export async function planBackup(
  fs: VaultFs,
  root: string,
  entries: ItemEntry[],
  projects: Project[],
  policy: BackupPolicy,
  now: Date,
): Promise<BackupPlan> {
  const base = root.replace(/\/+$/, "");
  const all = await listBackupFiles(fs, base);
  const byDir = new Map<string, { path: string; size: number }[]>();
  const always: { path: string; size: number }[] = [];
  for (const f of all) {
    const dir = ITEM_DIR.exec(f.path)?.[0];
    if (dir === undefined) always.push(f);
    else {
      const list = byDir.get(dir) ?? [];
      list.push(f);
      byDir.set(dir, list);
    }
  }

  const known = new Set(projects.map((p) => p.id));
  const used = new Map<string, number>();
  const full = new Set<string>();
  const skipped = new Map<string, { items: number; bytes: number }>();
  const files = always.map((f) => f.path);
  let totalBytes = always.reduce((s, f) => s + f.size, 0);

  const sorted = [...entries].sort(
    (a, b) =>
      b.item.createdAt.getTime() - a.item.createdAt.getTime() || b.item.id.localeCompare(a.item.id),
  );
  const planned = new Set<string>();
  for (const entry of sorted) {
    const dir = entry.item.dirPath.startsWith(`${base}/`)
      ? entry.item.dirPath.slice(base.length + 1).replace(/\/+$/, "")
      : null;
    if (dir === null || planned.has(dir)) continue;
    planned.add(dir);
    const dirFiles = byDir.get(dir) ?? [];
    byDir.delete(dir);
    const size = dirFiles.reduce((s, f) => s + f.size, 0);
    const topics = topicsOf(entry, known);
    const age = now.getTime() - entry.item.createdAt.getTime();
    const takers = topics.filter((t) => {
      const r = topicRule(policy, t);
      return r.include && (r.periodDays === null || age <= r.periodDays * DAY);
    });
    const charged = takers[0] ?? (topics[0] as string);
    let take = takers.length > 0 && !full.has(charged);
    if (take) {
      const limit = topicRule(policy, charged).limitBytes;
      const next = (used.get(charged) ?? 0) + size;
      if (limit !== null && next > limit) {
        full.add(charged);
        take = false;
      } else used.set(charged, next);
    }
    if (take) {
      files.push(...dirFiles.map((f) => f.path));
      totalBytes += size;
    } else {
      const s = skipped.get(charged) ?? { items: 0, bytes: 0 };
      s.items++;
      s.bytes += size;
      skipped.set(charged, s);
    }
  }
  // Теки записів, яких немає в entries (зламаний item.json тощо), не губимо.
  for (const rest of byDir.values()) {
    files.push(...rest.map((f) => f.path));
    totalBytes += rest.reduce((s, f) => s + f.size, 0);
  }

  const plan: BackupPlan = {
    files: files.sort(),
    totalBytes,
    skipped: [...skipped].map(([topicId, s]) => ({ topicId, ...s })),
  };
  if (policy.maxBytes !== null && totalBytes > policy.maxBytes)
    plan.tooLarge = { total: totalBytes, limit: policy.maxBytes };
  return plan;
}
