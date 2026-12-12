import {
  BACKUP_EVERY,
  BACKUP_KEEP,
  type BackupEvery,
  type BackupKeep,
  type BackupPlan,
  type BackupPolicy,
  DEFAULT_TOPIC_RULE,
  type ItemEntry,
  NO_TOPIC,
  type Project,
  type TopicBackupRule,
  topicRule,
} from "@study/vault";

const MB = 1024 * 1024;
const GB = 1024 * MB;

export const EVERY_OPTIONS: readonly BackupEvery[] = BACKUP_EVERY;
export const KEEP_OPTIONS: readonly BackupKeep[] = BACKUP_KEEP;
export const MAX_SIZE_OPTIONS: readonly (number | null)[] = [
  250 * MB,
  500 * MB,
  GB,
  2 * GB,
  5 * GB,
  10 * GB,
  null,
];
export const TOPIC_LIMIT_OPTIONS: readonly (number | null)[] = [
  null,
  50 * MB,
  100 * MB,
  250 * MB,
  500 * MB,
  GB,
  2 * GB,
  5 * GB,
];
export const PERIOD_OPTIONS: readonly (number | null)[] = [null, 7, 30, 90, 365];

/** Числа й `null` як рядкові id для аркуша варіантів. */
export const encodeOption = (v: number | null): string => (v === null ? "none" : String(v));
export const decodeOption = (id: string): number | null => (id === "none" ? null : Number(id));

/** «250 MB», «1,5 ГБ» — одиниці локалізує `Intl` (основа 1024). */
export function formatBytes(bytes: number, locale: string): string {
  const [unit, value] =
    bytes >= GB
      ? (["gigabyte", bytes / GB] as const)
      : bytes >= MB
        ? (["megabyte", bytes / MB] as const)
        : bytes >= 1024
          ? (["kilobyte", bytes / 1024] as const)
          : (["byte", bytes] as const);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: value < 10 && unit !== "byte" ? 1 : 0,
  }).format(value);
}

/** «2 години тому», «вчора»; `null` — копії ще не було. */
export function relativeTime(at: string | undefined, now: Date, locale: string): string | null {
  if (!at) return null;
  const t = Date.parse(at);
  if (Number.isNaN(t)) return null;
  const sec = Math.round((t - now.getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const abs = Math.abs(sec);
  if (abs < 60) return rtf.format(sec, "second");
  if (abs < 3600) return rtf.format(Math.round(sec / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(sec / 3600), "hour");
  return rtf.format(Math.round(sec / 86_400), "day");
}

const sameRule = (a: TopicBackupRule, b: TopicBackupRule) =>
  a.include === b.include && a.limitBytes === b.limitBytes && a.periodDays === b.periodDays;

/** Нове правило теми; правило, що збігається з типовим, прибирається з мапи. */
export function setTopicRule(
  policy: BackupPolicy,
  topicId: string,
  patch: Partial<TopicBackupRule>,
): BackupPolicy {
  const next = { ...topicRule(policy, topicId), ...patch };
  const topics = { ...policy.topics };
  if (sameRule(next, DEFAULT_TOPIC_RULE)) delete topics[topicId];
  else topics[topicId] = next;
  return { ...policy, topics };
}

/** Скільки тем налаштовано не за замовчуванням. */
export function customTopicCount(policy: BackupPolicy): number {
  return Object.values(policy.topics).filter((r) => !sameRule(r, DEFAULT_TOPIC_RULE)).length;
}

const ITEM_DIR = /^items\/[^/]+\/[^/]+\/[^/]+/;

/** Основна тема, інакше перша відома, інакше «Без теми» — так само рахує ліміт `planBackup`. */
function chargedTopic(entry: ItemEntry, known: Set<string>): string {
  const raw = Array.isArray(entry.item.json.projects) ? entry.item.json.projects : [];
  const refs = raw
    .map((p) => (p && typeof p === "object" ? (p as { id?: unknown; primary?: unknown }) : {}))
    .filter((p): p is { id: string; primary?: unknown } => typeof p.id === "string")
    .filter((p) => known.has(p.id));
  return (refs.find((p) => p.primary === true) ?? refs[0])?.id ?? NO_TOPIC;
}

export interface TopicUsage {
  /** Байти записів теми, що підуть у копію. */
  planned: number;
  /** Байти всіх записів теми. */
  total: number;
}

/**
 * Розмір кожної теми: усього й скільки з цього в плані копії. `files` — `listBackupFiles` (шляхи
 * відносно `root`), `plan` — `planBackup` за поточною політикою.
 */
export function topicUsage(
  entries: ItemEntry[],
  projects: Project[],
  files: { path: string; size: number }[],
  plan: Pick<BackupPlan, "files">,
  root: string,
): Record<string, TopicUsage> {
  const base = root.replace(/\/+$/, "");
  const dirSize = new Map<string, number>();
  for (const f of files) {
    const dir = ITEM_DIR.exec(f.path)?.[0];
    if (dir !== undefined) dirSize.set(dir, (dirSize.get(dir) ?? 0) + f.size);
  }
  const plannedDirs = new Set(
    plan.files.map((p) => ITEM_DIR.exec(p)?.[0]).filter((d): d is string => d !== undefined),
  );
  const known = new Set(projects.map((p) => p.id));
  const out: Record<string, TopicUsage> = {};
  for (const e of entries) {
    if (!e.item.dirPath.startsWith(`${base}/`)) continue;
    const dir = e.item.dirPath.slice(base.length + 1).replace(/\/+$/, "");
    const size = dirSize.get(dir) ?? 0;
    const topic = chargedTopic(e, known);
    const u = out[topic] ?? { planned: 0, total: 0 };
    u.total += size;
    if (plannedDirs.has(dir)) u.planned += size;
    out[topic] = u;
  }
  return out;
}

export interface TopicRow {
  id: string;
  /** `null` — «Без теми» (назва з i18n). */
  name: string | null;
  rule: TopicBackupRule;
}

/** Усі теми (і архівні — їхні записи теж ідуть у копію) за назвою, «Без теми» — останньою. */
export function topicRows(projects: Project[], policy: BackupPolicy, locale: string): TopicRow[] {
  const rows: TopicRow[] = projects
    .map((p) => ({ id: p.id, name: p.name, rule: topicRule(policy, p.id) }))
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", locale));
  rows.push({ id: NO_TOPIC, name: null, rule: topicRule(policy, NO_TOPIC) });
  return rows;
}
