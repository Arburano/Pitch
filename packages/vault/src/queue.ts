import { uuidv7 } from "@study/core";
import { join, type VaultFs } from "./fs";
import type { Json } from "./item";

/**
 * Черга задач між пристроями й фоновим виконавцем: `Inbox/queue/<id>.json`
 * (schemas/queue-task.schema.json, docs/port/CONVENTIONS.md «Фонова робота»).
 * Стан живе лише у файлі: нативний код і TS читають той самий файл, а Syncthing доставляє його
 * на інший пристрій. `pending → claimed → done | failed`.
 */

export const QUEUE_SCHEMA_VERSION = 2;

export type QueueTaskType =
  | "transcribe"
  | "web_search"
  | "reembed"
  | "download"
  | "transcribe_upload"
  | "notify";
export type QueueState = "pending" | "claimed" | "done" | "failed";
export type RunOn = "pc" | "phone" | "any";

export interface QueueTask {
  schemaVersion: number;
  id: string;
  type: QueueTaskType;
  itemId?: string;
  params?: Json;
  runOn: RunOn;
  createdAt: string;
  state: QueueState;
  claimedBy: string | null;
  error?: string;
  /** v2: заголовок і текст сповіщення (для `notify` і прогресу фонової задачі). */
  title?: string;
  body?: string;
  /** v2: куди відкрити додаток після натискання, напр. `inbox/item/<id>` або `sport/plan`. */
  link?: string;
  /** v2: 0…1 для довгих задач. */
  progress?: number;
  /** v2: скільки разів задача падала. */
  attempts?: number;
  /** v2: не брати задачу до цього часу (відкладений повтор). */
  notBefore?: string;
  updatedAt?: string;
}

export interface EnqueueInput {
  type: QueueTaskType;
  runOn: RunOn;
  itemId?: string;
  params?: Json;
  title?: string;
  body?: string;
  link?: string;
}

export interface QueueOptions {
  /** Стабільний id цього пристрою (`claimedBy`). */
  deviceId: string;
  deviceKind: "pc" | "phone";
  clock?: () => Date;
}

const STATE_RANK: Record<QueueState, number> = { pending: 0, claimed: 1, failed: 2, done: 3 };
/** Затримки повторів: 1 хв, 5 хв, 30 хв, далі — задача `failed`. */
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000];
/** Зайнята задача без оновлень довше за це — пристрій, мабуть, помер; її можна взяти знову. */
const STALE_CLAIM_MS = 30 * 60_000;

/** Конфліктна копія Syncthing: `name.sync-conflict-20261211-101500-ABCDEFG.json`. */
export const SYNC_CONFLICT = /\.sync-conflict-\d{8}-\d{6}-[A-Z0-9]{7}(?=\.[^.]+$|$)/;

export class Queue {
  private readonly clock: () => Date;

  constructor(
    private readonly fs: VaultFs,
    /** Тека `Inbox/`. */
    root: string,
    private readonly options: QueueOptions,
  ) {
    this.dir = join(root, "queue");
    this.clock = options.clock ?? (() => new Date());
  }

  private readonly dir: string;

  async enqueue(input: EnqueueInput): Promise<QueueTask> {
    const now = this.clock();
    const task: QueueTask = {
      schemaVersion: QUEUE_SCHEMA_VERSION,
      id: uuidv7(now.getTime()),
      type: input.type,
      ...(input.itemId ? { itemId: input.itemId } : {}),
      ...(input.params ? { params: input.params } : {}),
      runOn: input.runOn,
      createdAt: now.toISOString(),
      state: "pending",
      claimedBy: null,
      ...(input.title ? { title: input.title } : {}),
      ...(input.body ? { body: input.body } : {}),
      ...(input.link ? { link: input.link } : {}),
      updatedAt: now.toISOString(),
    };
    await this.write(task);
    return task;
  }

  async get(id: string): Promise<QueueTask | null> {
    try {
      const j: unknown = JSON.parse(await this.fs.readText(join(this.dir, `${id}.json`)));
      return isTask(j) ? j : null;
    } catch {
      return null;
    }
  }

  /** Усі задачі, старіші першими. Конфліктні копії Syncthing спершу зливаються. */
  async list(filter: { state?: QueueState; type?: QueueTaskType } = {}): Promise<QueueTask[]> {
    await this.resolveConflicts();
    const out: QueueTask[] = [];
    for (const f of await this.fs.list(this.dir)) {
      if (f.isDir || !f.name.endsWith(".json") || SYNC_CONFLICT.test(f.name)) continue;
      const t = await this.get(f.name.slice(0, -5));
      if (!t) continue;
      if (filter.state && t.state !== filter.state) continue;
      if (filter.type && t.type !== filter.type) continue;
      out.push(t);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Чи може цей пристрій узяти задачу зараз. */
  canRun(task: QueueTask, types?: readonly QueueTaskType[]): boolean {
    const now = this.clock().getTime();
    if (types && !types.includes(task.type)) return false;
    if (task.runOn !== "any" && task.runOn !== this.options.deviceKind) return false;
    if (task.notBefore && Date.parse(task.notBefore) > now) return false;
    if (task.state === "pending") return true;
    // Зависла задача іншого (або цього ж, перезапущеного) пристрою.
    return (
      task.state === "claimed" &&
      now - Date.parse(task.updatedAt ?? task.createdAt) > STALE_CLAIM_MS
    );
  }

  /** Бере першу доступну задачу (з дозволених типів) і позначає її своєю. */
  async claimNext(types?: readonly QueueTaskType[]): Promise<QueueTask | null> {
    for (const t of await this.list()) {
      if (this.canRun(t, types))
        return this.update(t.id, { state: "claimed", claimedBy: this.options.deviceId });
    }
    return null;
  }

  async claim(id: string): Promise<QueueTask | null> {
    const t = await this.get(id);
    if (!t || !this.canRun(t)) return null;
    return this.update(id, { state: "claimed", claimedBy: this.options.deviceId });
  }

  setProgress(id: string, progress: number, body?: string): Promise<QueueTask> {
    return this.update(id, {
      progress: Math.min(1, Math.max(0, progress)),
      ...(body ? { body } : {}),
    });
  }

  complete(id: string): Promise<QueueTask> {
    return this.update(id, { state: "done", progress: 1 });
  }

  /** Помилка: `retry` — повернути в `pending` з затримкою, поки не вичерпано спроби. */
  async fail(id: string, error: string, opts: { retry?: boolean } = {}): Promise<QueueTask> {
    const t = await this.get(id);
    if (!t) throw new Error(`Queue task ${id} not found`);
    const attempts = (t.attempts ?? 0) + 1;
    const delay = RETRY_DELAYS_MS[attempts - 1];
    if (opts.retry && delay !== undefined) {
      return this.update(id, {
        state: "pending",
        claimedBy: null,
        error,
        attempts,
        notBefore: new Date(this.clock().getTime() + delay).toISOString(),
      });
    }
    return this.update(id, { state: "failed", error, attempts });
  }

  /** Повернути задачу в роботу вручну (кнопка «Повторити»). */
  retry(id: string): Promise<QueueTask> {
    return this.update(id, {
      state: "pending",
      claimedBy: null,
      attempts: 0,
      notBefore: undefined,
      error: undefined,
    });
  }

  async remove(id: string): Promise<void> {
    await this.fs.remove(join(this.dir, `${id}.json`));
  }

  /** Прибирає виконані задачі, старші за `days` днів. Повертає кількість. */
  async purgeFinished(days = 7): Promise<number> {
    const cutoff = this.clock().getTime() - days * 86_400_000;
    let removed = 0;
    for (const t of await this.list({ state: "done" })) {
      if (Date.parse(t.updatedAt ?? t.createdAt) < cutoff) {
        await this.remove(t.id);
        removed++;
      }
    }
    return removed;
  }

  /**
   * Дві копії одного файлу (обидва пристрої змінили задачу між синхронізаціями) зливаються:
   * перемагає «далі просунутий» стан, за рівності — пізніший `updatedAt`.
   */
  async resolveConflicts(): Promise<number> {
    let merged = 0;
    for (const f of await this.fs.list(this.dir)) {
      if (f.isDir || !SYNC_CONFLICT.test(f.name)) continue;
      const conflictPath = join(this.dir, f.name);
      const mainName = f.name.replace(SYNC_CONFLICT, "");
      const mainPath = join(this.dir, mainName);
      const other = await this.readRaw(conflictPath);
      const main = await this.readRaw(mainPath);
      if (other && (!main || pickTask(main, other) === other)) {
        await this.writeAtomic(mainPath, other);
      }
      await this.fs.remove(conflictPath);
      merged++;
    }
    return merged;
  }

  private async update(id: string, changes: Partial<QueueTask>): Promise<QueueTask> {
    const t = await this.get(id);
    if (!t) throw new Error(`Queue task ${id} not found`);
    const next: QueueTask = { ...t, ...changes, updatedAt: this.clock().toISOString() };
    for (const [k, v] of Object.entries(next))
      if (v === undefined) delete (next as unknown as Json)[k];
    next.schemaVersion = QUEUE_SCHEMA_VERSION;
    await this.write(next);
    return next;
  }

  private async readRaw(path: string): Promise<QueueTask | null> {
    try {
      const j: unknown = JSON.parse(await this.fs.readText(path));
      return isTask(j) ? j : null;
    } catch {
      return null;
    }
  }

  private async write(task: QueueTask): Promise<void> {
    await this.fs.mkdir(this.dir);
    await this.writeAtomic(join(this.dir, `${task.id}.json`), task);
  }

  private async writeAtomic(path: string, task: QueueTask): Promise<void> {
    await this.fs.writeText(`${path}.tmp`, `${JSON.stringify(task, null, 2)}\n`);
    await this.fs.rename(`${path}.tmp`, path);
  }
}

export function pickTask(a: QueueTask, b: QueueTask): QueueTask {
  const rank = STATE_RANK[b.state] - STATE_RANK[a.state];
  if (rank !== 0) return rank > 0 ? b : a;
  return (b.updatedAt ?? b.createdAt) > (a.updatedAt ?? a.createdAt) ? b : a;
}

function isTask(j: unknown): j is QueueTask {
  if (!j || typeof j !== "object") return false;
  const t = j as Json;
  return typeof t.id === "string" && typeof t.type === "string" && typeof t.state === "string";
}
