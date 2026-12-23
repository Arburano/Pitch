/**
 * Чиста логіка конектора: без SpreadsheetApp, тому тестується в Node.
 * gas.ts завантажує аркуші в ServerState, викликає handleSync і записує змінені таблиці назад.
 *
 * Модель: один аркуш = одна таблиця; рядок 1 — заголовки (SQL-імена колонок), далі рядки.
 * Службова колонка `server_seq` — монотонний номер запису на сервері (курсор клієнтів).
 * Усі значення зберігаються як текст (формат аркуша «@»), щоб Sheets не перетворював
 * «1984» на число чи «2024-01-01» на дату; типи відновлює клієнт за своєю схемою.
 */
import type { SyncRequest, SyncResponse, WireChangeDto } from "@study/sync/protocol";

export const PROTOCOL_VERSION = 1;
export const SEQ_COLUMN = "server_seq";
/** Журнали: тільки вставка, без перезапису (той самий список, що й у packages/db). */
export const APPEND_ONLY = new Set([
  "srs_review_log",
  "activity_log",
  "assessment_attempt",
  "lab_attempt",
  "training_attempt",
  "lesson_attempt",
  "reading_attempt",
  "benchmark_result",
  "agent_proposal_decision",
  "sp_body_metric",
  "ws_checkin",
]);
export const MAX_PULL = 1000;
const TABLE_RE = /^[a-z][a-z0-9_]{0,62}$/;
const COLUMN_RE = /^[a-z][a-z0-9_]{0,62}$/;
const REV_RE = /^(\d{13})-([0-9a-f]{4})-([A-Za-z0-9_.-]+)$/;
/** Пристрій-«автор» ручних правок в аркуші. */
export const SHEET_DEVICE = "sheet";

export type Cell = string;

export interface SheetTable {
  headers: string[];
  /** Рядки без заголовка, у порядку аркуша. */
  rows: Cell[][];
  /** Змінено в цьому запиті — gas.ts перепише аркуш. */
  dirty?: boolean;
}

export interface ServerState {
  seq: number;
  tables: Map<string, SheetTable>;
}

export function toCell(value: unknown): Cell {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new Error("Unsupported value type");
}

function col(table: SheetTable, name: string): number {
  return table.headers.indexOf(name);
}

function ensureColumn(table: SheetTable, name: string): number {
  let i = col(table, name);
  if (i < 0) {
    table.headers.push(name);
    for (const r of table.rows) r.push("");
    i = table.headers.length - 1;
    table.dirty = true;
  }
  return i;
}

function getTable(state: ServerState, name: string): SheetTable {
  let t = state.tables.get(name);
  if (!t) {
    t = { headers: ["id", SEQ_COLUMN], rows: [], dirty: true };
    state.tables.set(name, t);
  }
  return t;
}

function rowToObject(table: SheetTable, row: Cell[]): Record<string, string> {
  const out: Record<string, string> = {};
  table.headers.forEach((h, i) => {
    if (h !== SEQ_COLUMN) out[h] = row[i] ?? "";
  });
  return out;
}

/** Безпечне порівняння ключа (без раннього виходу на першій відмінності). */
export function keysEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

type Fail = Extract<SyncResponse, { ok: false }>;
const fail = (error: Fail["error"], message?: string): Fail => ({ ok: false, error, message });

/** Мінімальна перевірка без zod (GAS-бандл без залежностей). */
export function parseRequest(body: unknown): SyncRequest | Fail {
  if (typeof body !== "object" || body === null)
    return fail("bad_request", "Body is not an object");
  const b = body as Record<string, unknown>;
  if (b.v !== PROTOCOL_VERSION) return fail("version", `Expected protocol v${PROTOCOL_VERSION}`);
  if (typeof b.apiKey !== "string" || typeof b.deviceId !== "string" || !b.deviceId) {
    return fail("bad_request", "apiKey and deviceId are required");
  }
  if (typeof b.cursor !== "number" || !Number.isInteger(b.cursor) || b.cursor < 0) {
    return fail("bad_request", "Invalid cursor");
  }
  if (!Array.isArray(b.changes) || b.changes.length > 1000) {
    return fail("bad_request", "Invalid changes");
  }
  for (const c of b.changes as unknown[]) {
    const ch = c as WireChangeDto;
    if (typeof ch !== "object" || ch === null || typeof ch.table !== "string") {
      return fail("bad_request", "Invalid change");
    }
    if (typeof ch.row !== "object" || ch.row === null || Array.isArray(ch.row)) {
      return fail("bad_request", "Invalid row");
    }
  }
  return b as unknown as SyncRequest;
}

/** Записати одну зміну. Повертає true, якщо прийнято (LWW або нова вставка). */
function applyChange(state: ServerState, change: WireChangeDto): boolean {
  if (!TABLE_RE.test(change.table)) return false;
  const id = change.row.id;
  const rev = change.row.rev;
  if (typeof id !== "string" || !id || typeof rev !== "string" || !REV_RE.test(rev)) return false;
  const columns = Object.keys(change.row).filter((k) => k !== SEQ_COLUMN);
  if (!columns.every((k) => COLUMN_RE.test(k))) return false;

  const table = getTable(state, change.table);
  const idCol = col(table, "id");
  const existing = table.rows.find((r) => r[idCol] === id);
  if (existing) {
    if (APPEND_ONLY.has(change.table)) return false;
    const revCol = col(table, "rev");
    if (revCol >= 0 && !((existing[revCol] ?? "") < rev)) return false;
  }

  const indices = columns.map((k) => ensureColumn(table, k));
  const seqCol = col(table, SEQ_COLUMN);
  const row = existing ?? table.headers.map(() => "");
  columns.forEach((k, i) => {
    row[indices[i] as number] = toCell(change.row[k]);
  });
  // Колонки, яких клієнт не надіслав (стара версія схеми), лишаються як були.
  row[seqCol] = String(++state.seq);
  if (!existing) table.rows.push(row);
  table.dirty = true;
  return true;
}

/** Зміни після курсора від інших пристроїв, у порядку server_seq. */
function pull(state: ServerState, cursor: number, deviceId: string) {
  const found: { seq: number; change: WireChangeDto }[] = [];
  for (const [name, table] of state.tables) {
    const seqCol = col(table, SEQ_COLUMN);
    const devCol = col(table, "device_id");
    if (seqCol < 0) continue;
    for (const r of table.rows) {
      const seq = Number(r[seqCol]);
      if (!(seq > cursor)) continue;
      if (devCol >= 0 && r[devCol] === deviceId) continue;
      found.push({ seq, change: { table: name, row: rowToObject(table, r) } });
    }
  }
  found.sort((a, b) => a.seq - b.seq);
  const page = found.slice(0, MAX_PULL);
  const hasMore = found.length > MAX_PULL;
  const last = page[page.length - 1];
  return {
    changes: page.map((f) => f.change),
    hasMore,
    // Якщо віддали все, курсор стрибає на кінець (власні зміни пристрою пропускаються назавжди).
    cursor: hasMore && last ? last.seq : Math.max(cursor, state.seq),
  };
}

export function handleSync(state: ServerState, body: unknown, apiKey: string): SyncResponse {
  const req = parseRequest(body);
  if ("ok" in req) return req;
  if (!keysEqual(req.apiKey, apiKey)) return fail("unauthorized");
  let accepted = 0;
  for (const change of req.changes) {
    if (applyChange(state, change)) accepted++;
  }
  const { changes, hasMore, cursor } = pull(state, req.cursor, req.deviceId);
  return { ok: true, v: PROTOCOL_VERSION, cursor, changes, hasMore, accepted };
}

/** Новий rev для ручної правки в аркуші: гарантовано більший за попередній. */
export function bumpRev(prev: string, now: number): string {
  const m = REV_RE.exec(prev);
  let ms = now;
  let counter = 0;
  if (m?.[1] && m[2]) {
    const prevMs = Number(m[1]);
    if (prevMs >= now) {
      ms = prevMs;
      counter = Number.parseInt(m[2], 16) + 1;
    }
  }
  return `${String(ms).padStart(13, "0")}-${counter.toString(16).padStart(4, "0")}-${SHEET_DEVICE}`;
}

/**
 * Ручна правка рядків в аркуші (installable onEdit): новий rev/server_seq,
 * щоб пристрої прийняли зміну за LWW. rowIndexes — індекси в table.rows.
 */
export function markEdited(
  state: ServerState,
  table: SheetTable,
  rowIndexes: number[],
  now: number,
) {
  const seqCol = ensureColumn(table, SEQ_COLUMN);
  const revCol = col(table, "rev");
  const devCol = col(table, "device_id");
  const updCol = col(table, "updated_at");
  for (const i of rowIndexes) {
    const row = table.rows[i];
    if (!row?.[col(table, "id")]) continue;
    if (revCol >= 0) row[revCol] = bumpRev(row[revCol] ?? "", now);
    if (devCol >= 0) row[devCol] = SHEET_DEVICE;
    if (updCol >= 0) row[updCol] = String(now);
    row[seqCol] = String(++state.seq);
  }
  table.dirty = true;
}
