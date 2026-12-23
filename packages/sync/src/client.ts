import {
  ackOutbox,
  applyRemote,
  collectOutbox,
  getMeta,
  type LocalStore,
  META,
  type OutboxBatch,
  SYNCED_TABLES,
  type SyncedTableName,
  setMeta,
  type WireChange,
} from "@study/db";
import { ackSeqs, collectOutboxFor, outboxFilter, type TableFilter } from "./filter";
import {
  PROTOCOL_VERSION,
  type SyncErrorCode,
  type SyncRequest,
  type SyncResponse,
  syncResponse,
} from "./protocol";

/** Як доставити запит на сервер. HTTP — для GAS; у тестах — сервер у пам'яті. */
export interface SyncTransport {
  send(request: SyncRequest): Promise<unknown>;
}

export class SyncError extends Error {
  constructor(
    readonly code: SyncErrorCode | "network" | "protocol",
    message?: string,
  ) {
    super(message ?? code);
    this.name = "SyncError";
  }
}

/**
 * HTTP-транспорт для веб-застосунку GAS. `text/plain` — «простий» CORS-запит без preflight,
 * який Apps Script не вміє обробляти; тіло все одно JSON.
 */
export function httpTransport(url: string, fetchImpl: typeof fetch = fetch): SyncTransport {
  return {
    async send(request) {
      let res: Response;
      try {
        res = await fetchImpl(url, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(request),
          redirect: "follow",
        });
      } catch (e) {
        throw new SyncError("network", e instanceof Error ? e.message : String(e));
      }
      if (!res.ok) throw new SyncError("network", `HTTP ${res.status}`);
      try {
        return await res.json();
      } catch {
        // GAS повертає HTML-сторінку, якщо доступ до веб-застосунку не «Anyone».
        throw new SyncError("protocol", "Response is not JSON");
      }
    },
  };
}

export interface SyncOptions {
  apiKey: string;
  batchSize?: number;
  /** Запобіжник від нескінченного циклу. */
  maxRounds?: number;
  /**
   * Синхронізувати лише ці таблиці (Finance — лише `fin_*`, рішення 7 у docs/finance/PLAN.md).
   * Відправляються лише їхні зміни з черги (зміни інших таблиць лишаються в черзі), а чужі
   * таблиці з відповіді сервера не застосовуються. Коли у фільтрі з'являється нова таблиця, усе
   * читається з початку: курсор сервера спільний і вже минув її рядки.
   * Без фільтра — як раніше (Study).
   */
  tables?: readonly SyncedTableName[] | ((table: string) => boolean);
}

export interface SyncReport {
  pushed: number;
  pulled: number;
  rounds: number;
  cursor: number;
  at: number;
}

/**
 * Курсор для читання. Нова таблиця у фільтрі — з нуля: її старі рядки сервер віддавав раніше, і
 * база їх пропустила. Повторне читання безпечне (LWW за rev).
 */
async function startCursor(store: LocalStore, filter: TableFilter): Promise<number> {
  const tables = Object.keys(SYNCED_TABLES).filter(filter).sort();
  const saved = await getMeta(store.db, META.syncTables);
  let known: unknown = null;
  try {
    known = saved ? JSON.parse(saved) : null;
  } catch {
    // Битий запис — як невідомий.
  }
  const cursor = Number((await getMeta(store.db, META.syncCursor)) ?? 0);
  const seen: unknown[] = Array.isArray(known) ? known : [];
  const grown = tables.some((t) => !seen.includes(t));
  if (grown) await setMeta(store.db, META.syncCursor, "0");
  const next = JSON.stringify(tables);
  if (next !== saved) await setMeta(store.db, META.syncTables, next);
  return grown ? 0 : cursor;
}

/**
 * Один сеанс синхронізації: поки є що відправити або отримати — обмінюємося пачками.
 * Локальна черга чиститься лише після відповіді сервера, тож обрив зв'язку нічого не губить
 * (повторна відправка ідемпотентна завдяки LWW за rev).
 */
export async function syncOnce(
  store: LocalStore,
  transport: SyncTransport,
  opts: SyncOptions,
): Promise<SyncReport> {
  const batchSize = opts.batchSize ?? 500;
  const maxRounds = opts.maxRounds ?? 50;
  const filter: TableFilter | null = opts.tables ? outboxFilter(opts.tables) : null;
  const collect = (limit: number): Promise<OutboxBatch & { seqs?: number[] }> =>
    filter ? collectOutboxFor(store, filter, limit) : collectOutbox(store, limit);
  let cursor = filter
    ? await startCursor(store, filter)
    : Number((await getMeta(store.db, META.syncCursor)) ?? 0);
  let pushed = 0;
  let pulled = 0;
  let rounds = 0;

  while (rounds < maxRounds) {
    rounds++;
    const batch = await collect(batchSize);
    const raw = await transport.send({
      v: PROTOCOL_VERSION,
      apiKey: opts.apiKey,
      deviceId: store.deviceId,
      cursor,
      changes: batch.changes,
    });
    const parsed = syncResponse.safeParse(raw);
    if (!parsed.success) throw new SyncError("protocol", parsed.error.message);
    const res: SyncResponse = parsed.data;
    if (!res.ok) throw new SyncError(res.error, res.message);

    const incoming = res.changes as WireChange[];
    await applyRemote(store, filter ? incoming.filter((c) => filter(c.table)) : incoming);
    if (batch.seqs) await ackSeqs(store, batch.seqs);
    else if (batch.upToSeq > 0) await ackOutbox(store, batch.upToSeq);
    cursor = res.cursor;
    await setMeta(store.db, META.syncCursor, String(cursor));
    pushed += batch.changes.length;
    pulled += filter ? incoming.filter((c) => filter(c.table)).length : incoming.length;

    const morePush = batch.changes.length > 0 && (await collect(1)).changes.length > 0;
    if (!res.hasMore && !morePush) break;
  }

  const at = store.now();
  await setMeta(store.db, META.lastSyncAt, String(at));
  return { pushed, pulled, rounds, cursor, at };
}
