import { type DuplicateGroup, duplicateGroups } from "./duplicates";
import { extensionOf } from "./kinds";
import type { IndexRecord } from "./record";

/** Чому файл пропонується переглянути. Порядок — порядок карток у стрічці. */
export const REASONS = ["exact", "copy", "series", "installer", "large", "screenshot"] as const;
export type Reason = (typeof REASONS)[number];

export interface Card {
  path: string;
  size: number;
  reason: Reason;
  /** Для дублікатів: файл, який лишається. */
  keeps?: string;
}

export type Decision = "keep" | "delete";

const DAY = 86_400_000;
const LARGE_BYTES = 500 * 1024 * 1024;
const INSTALLERS = new Set(["apk", "exe", "msi", "dmg", "iso", "deb", "rpm", "appimage"]);
const SCREENSHOT = /(screenshot|screen shot|знімок екрана|снимок экрана)/i;

/**
 * Стрічка для свайпу: лише пропозиції — нічого не видаляється без рішення людини. Оригінал групи
 * дублікатів у стрічку не потрапляє; уже вирішене не показується знову.
 */
export function cleanupDeck(
  records: readonly IndexRecord[],
  decisions: ReadonlyMap<string, Decision>,
  now: number,
  groups: readonly DuplicateGroup[] = duplicateGroups(records),
): Card[] {
  const byPath = new Map(records.map((r) => [r.path, r]));
  const cards = new Map<string, Card>();
  const add = (path: string, reason: Reason, keeps?: string) => {
    const record = byPath.get(path);
    if (record && !cards.has(path) && !decisions.has(path))
      cards.set(path, { path, size: record.size, reason, ...(keeps ? { keeps } : {}) });
  };
  const originals = new Set(groups.map((g) => g.paths[0]));
  for (const group of groups)
    for (const path of group.paths.slice(1)) add(path, group.type, group.paths[0]);
  for (const r of records) {
    if (originals.has(r.path)) continue;
    const old = now - r.modified > 30 * DAY;
    if (old && INSTALLERS.has(extensionOf(r.path))) add(r.path, "installer");
    else if (r.size >= LARGE_BYTES) add(r.path, "large");
    else if (old && r.kind === "photo" && SCREENSHOT.test(r.path)) add(r.path, "screenshot");
  }
  return [...cards.values()].sort(
    (a, b) => REASONS.indexOf(a.reason) - REASONS.indexOf(b.reason) || b.size - a.size,
  );
}

/**
 * Запобіжник перед видаленням: з кожної групи однакових файлів і копій хоч один лишається, навіть
 * якщо позначено всі (наприклад, групи перерахувалися після попереднього видалення).
 */
export function safeQueue(
  queued: readonly string[],
  groups: readonly DuplicateGroup[],
): { remove: string[]; spared: string[] } {
  const marked = new Set(queued);
  const spared: string[] = [];
  for (const { type, paths } of groups) {
    const head = paths[0];
    if (type !== "series" && head !== undefined && paths.every((p) => marked.has(p))) {
      marked.delete(head);
      spared.push(head);
    }
  }
  return { remove: queued.filter((p) => marked.has(p)), spared };
}
