import {
  type MirrorConflict,
  type MirrorExportResult,
  type MirrorImportResult,
  type MirrorStatusItem,
  parseMirror,
} from "@study/workspace-module";

/**
 * Дзеркало задач у `Задачі.md` у застосунку (W8c2, PLAN.md рішення 16): одна черга для експорту
 * й імпорту, дебаунс 2 с після мутацій, синхронізація з файлами при старті / поверненні / опитуванні.
 *
 * **Захист резервної копії.** Модуль при імпорті й експорті переписує файл з бази й прибирає
 * рядки з `^ws-id`, яких у базі немає. На новому пристрої чи після перевстановлення (порожня
 * база, а файли — резервна копія) це стерло б копію. Тому файл, для якого на цьому пристрої ще
 * немає стану дзеркала (`exportedAt = null`) і в якому є задачі, невідомі базі, не чіпається:
 * подія `blocked` → застосунок пропонує «Відновити задачі з файлів».
 */

export type MirrorEvent =
  | {
      kind: "imported";
      updated: number;
      created: number;
      conflicts: MirrorConflict[];
    }
  | { kind: "blocked"; paths: string[] }
  | { kind: "error"; message: string };

export interface MirrorSyncDeps {
  /** Команди `ws.mirror.*` (контекст з теками нотаток). */
  run<T>(id: string, input?: unknown): Promise<T>;
  /** Вміст файлу відносно сховища; null — немає. */
  readFile(rel: string): Promise<string | null>;
  /** Час зміни файлу відносно сховища (epoch мс); null — невідомо. */
  modifiedAt(rel: string): Promise<number | null>;
  /** Задача з таким id є в базі (не видалена). */
  taskExists(id: string): Promise<boolean>;
  /** Перечитати ці нотатки в індексі після запису дзеркала. */
  refreshNotes(paths: string[]): Promise<void>;
  /** Перечитати екрани (імпорт змінив задачі). */
  changed(): void;
  enabled(): boolean;
  onEvent(e: MirrorEvent): void;
  delayMs?: number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(t: unknown): void;
}

export interface MirrorRunSummary {
  written: number;
  unchanged: number;
  skipped: number;
  updated: number;
  created: number;
  conflicts: MirrorConflict[];
  blocked: string[];
}

const emptySummary = (): MirrorRunSummary => ({
  written: 0,
  unchanged: 0,
  skipped: 0,
  updated: 0,
  created: 0,
  conflicts: [],
  blocked: [],
});

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class MirrorSync {
  private chain: Promise<unknown> = Promise.resolve();
  private timer: unknown = null;
  /** `null` — усі файли. */
  private pending: Set<string> | null | undefined;
  private blockedNow: string[] = [];
  private listeners = new Set<() => void>();
  /** Останній завершений прохід (для налаштувань). */
  last: { at: number; summary: MirrorRunSummary } | null = null;

  constructor(private readonly deps: MirrorSyncDeps) {}

  /** Файли, які зараз не чіпаємо (див. «Захист резервної копії»). */
  get blocked(): readonly string[] {
    return this.blockedNow;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emitChange() {
    for (const fn of this.listeners) fn();
  }

  /** Після мутації: експорт цих ключів (`projectId` / `inbox`) через 2 с; без ключів — усе. */
  schedule(keys?: (string | null)[]): void {
    if (!this.deps.enabled()) return;
    const clean = keys?.filter((k): k is string => typeof k === "string" && k !== "");
    if (!clean || clean.length === 0 || this.pending === null) this.pending = null;
    else {
      this.pending ??= new Set();
      for (const k of clean) this.pending.add(k);
    }
    const set = this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    const clear = this.deps.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
    if (this.timer !== null) clear(this.timer);
    this.timer = set(() => {
      this.timer = null;
      void this.flush();
    }, this.deps.delayMs ?? 2000);
  }

  /** Виконати відкладений експорт зараз (закриття, тести). */
  flush(): Promise<MirrorRunSummary | null> {
    if (this.timer !== null) {
      (this.deps.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)))(
        this.timer,
      );
      this.timer = null;
    }
    const keys = this.pending;
    this.pending = undefined;
    if (keys === undefined) return this.chain.then(() => null);
    return this.enqueue(async (s) => {
      const items = keys === null ? undefined : [...keys];
      await this.exportTargets(s, items);
    });
  }

  /** Старт, повернення в застосунок, опитування: спершу імпорт змінених файлів, потім експорт усього. */
  syncFromFiles(): Promise<MirrorRunSummary | null> {
    if (!this.deps.enabled()) return Promise.resolve(null);
    return this.enqueue(async (s) => {
      await this.exportTargets(s, undefined);
    });
  }

  /** «Експортувати зараз» — те саме, що синхронізація, але й коли перемикач вимкнено. */
  exportNow(): Promise<MirrorRunSummary | null> {
    this.pending = undefined;
    return this.enqueue(async (s) => {
      await this.exportTargets(s, undefined);
    });
  }

  /** Довільна дія в тій самій черзі (перебудова, відновлення). */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(fn);
    this.chain = p.catch(() => undefined);
    return p;
  }

  private enqueue(fn: (s: MirrorRunSummary) => Promise<void>): Promise<MirrorRunSummary | null> {
    return this.exclusive(async () => {
      const s = emptySummary();
      try {
        await fn(s);
      } catch (e) {
        console.error("workspace: the Задачі.md mirror failed", e);
        this.deps.onEvent({ kind: "error", message: message(e) });
        return null;
      }
      this.finish(s);
      return s;
    });
  }

  private finish(s: MirrorRunSummary) {
    this.last = { at: Date.now(), summary: s };
    if (s.updated || s.created) this.deps.changed();
    if (s.updated || s.created || s.conflicts.length) {
      this.deps.onEvent({
        kind: "imported",
        updated: s.updated,
        created: s.created,
        conflicts: s.conflicts,
      });
    }
    const before = this.blockedNow.join("\n");
    this.blockedNow = s.blocked;
    if (s.blocked.length && s.blocked.join("\n") !== before) {
      this.deps.onEvent({ kind: "blocked", paths: s.blocked });
    }
    this.emitChange();
  }

  /** Файл ще не дзеркалився на цьому пристрої, а в ньому є задачі, невідомі базі. */
  private async orphaned(item: MirrorStatusItem): Promise<boolean> {
    if (!item.path || !item.exists || item.exportedAt !== null) return false;
    const content = await this.deps.readFile(item.path);
    if (content === null) return false;
    const parsed = parseMirror(content);
    if (!parsed.isMirror) return false;
    for (const line of parsed.tasks) {
      if (line.id && !(await this.deps.taskExists(line.id))) return true;
    }
    return false;
  }

  private addImport(s: MirrorRunSummary, r: MirrorImportResult | undefined, wrote: Set<string>) {
    if (r?.status !== "imported") return;
    s.updated += r.updated.length;
    s.created += r.created.length;
    s.conflicts.push(...r.conflicts);
    if (r.rewritten) wrote.add(r.path);
  }

  private async exportTargets(s: MirrorRunSummary, keys: string[] | undefined) {
    const items: MirrorStatusItem[] = [];
    if (keys === undefined) {
      items.push(...(await this.deps.run<{ items: MirrorStatusItem[] }>("ws.mirror.status")).items);
    } else {
      for (const k of keys) {
        try {
          const r = await this.deps.run<{ items: MirrorStatusItem[] }>("ws.mirror.status", {
            projectId: k,
          });
          items.push(...r.items);
        } catch (e) {
          // Проєкт видалено між мутацією й експортом — нічого експортувати.
          console.warn(`workspace: mirror status for ${k} failed`, e);
        }
      }
    }
    const wrote = new Set<string>();
    for (const item of items) {
      if (await this.orphaned(item)) {
        if (item.path) s.blocked.push(item.path);
        continue;
      }
      const mtime = item.path && item.fileChanged ? await this.deps.modifiedAt(item.path) : null;
      const out = await this.deps.run<{ results: MirrorExportResult[] }>("ws.mirror.export", {
        projectId: item.projectId,
        ...(mtime ? { modifiedAt: new Date(mtime).toISOString() } : {}),
      });
      for (const r of out.results) {
        if (r.status === "written") s.written++;
        else if (r.status === "unchanged") s.unchanged++;
        else s.skipped++;
        if (r.status === "written" && r.path) wrote.add(r.path);
        this.addImport(s, r.imported, wrote);
      }
    }
    if (wrote.size) {
      await this.deps.refreshNotes([...wrote]).catch((e: unknown) => {
        console.warn("workspace: could not refresh mirrored notes", e);
      });
    }
  }
}

/**
 * Що зачіпає мутація (викликається лише для команд з `mutates: true`): задачі й проєкти, ключі
 * яких застосунок знаходить через `mirrorKeyOfTask`; `all` — невідомо, експортувати всі файли.
 * `null` — дзеркала не стосується.
 */
export function mirrorKeysFor(
  id: string,
  input: unknown,
  output: unknown,
): { taskIds: string[]; projectIds: string[]; all: boolean } | null {
  const i = (input ?? {}) as Record<string, unknown>;
  const o = (output ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? [v] : []);
  if (id.startsWith("ws.task.")) {
    if (id === "ws.task.get" || id === "ws.task.list" || id === "ws.task.parse") return null;
    const taskIds = [...str(i.id), ...str(o.id)];
    const ids = Array.isArray(i.ids) ? i.ids.filter((x): x is string => typeof x === "string") : [];
    const projectIds = [...str(i.projectId)];
    // Переміщення / пакетні дії / нові задачі без id у відповіді — простіше перевірити всі файли.
    const all = taskIds.length === 0 || ids.length > 0 || id === "ws.task.move";
    return { taskIds: [...new Set([...taskIds, ...ids])], projectIds, all };
  }
  if (id.startsWith("ws.project.")) {
    if (id === "ws.project.get" || id === "ws.project.list") return null;
    const projectIds = [...str(i.id), ...str(o.id)];
    return { taskIds: [], projectIds, all: projectIds.length === 0 };
  }
  if (id.startsWith("ws.mirror.")) return null;
  // Використання застосунків (W8j) — приватне й локальне: задач не змінює, у файли не йде.
  if (id.startsWith("ws.usage.") || id.startsWith("ws.focus.")) return null;
  // Інші `ws.*` (план дня тощо) і застосовані пропозиції агента — невідомо що: усе.
  if (id.startsWith("ws.") || id.startsWith("agent.proposal.apply")) {
    return { taskIds: [], projectIds: [], all: true };
  }
  return null;
}
