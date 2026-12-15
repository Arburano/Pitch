/**
 * Експорт і резервна копія Finance (F9): CSV операцій, повний JSON усіх синхронізованих `fin_*`
 * таблиць (разом із м'яко видаленими рядками — щоб відновлення не «воскрешало» видалене) і
 * відновлення з нього, яке ніколи не перезаписує новіші рядки (злиття за id + rev, як LWW
 * синхронізації). Локальний кеш ринку (`fin_market_cache`), `local_meta` і секрети в копію не
 * потрапляють: ключів у базі немає взагалі (системне сховище).
 */
import { defineCommand } from "@study/commands";
import {
  isSyncedTableName,
  META,
  SYNCED_TABLES,
  type SyncedTableName,
  schema,
  setMeta,
} from "@study/db";
import { and, asc, eq, getTableColumns, gte, inArray, lte, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { type FinanceCtx, readSettings } from "./context";
import { DATE_RE } from "./dates";
import { FinanceError } from "./errors";
import { minorToDecimal } from "./money";

/** Синхронізовані таблиці Finance — і фільтр `syncOnce`, і зміст резервної копії. */
export const FINANCE_SYNC_TABLES: readonly SyncedTableName[] = (
  Object.keys(SYNCED_TABLES) as SyncedTableName[]
).filter((name) => name.startsWith("fin_"));

export const isFinanceTable = (name: string): name is SyncedTableName =>
  (FINANCE_SYNC_TABLES as readonly string[]).includes(name);

export const BACKUP_FORMAT = "lifeos-finance-backup";
export const BACKUP_VERSION = 1;

/** Файл резервної копії: рядки — у форматі передачі синхронізації (SQL-імена колонок). */
export interface FinanceBackup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  /** ISO 8601 UTC. */
  exportedAt: string;
  deviceId: string;
  baseCurrency: string;
  tables: Partial<Record<SyncedTableName, Record<string, unknown>[]>>;
}

const tableOf = (name: SyncedTableName) => SYNCED_TABLES[name].table as SQLiteTable;
const columnsOf = (table: SQLiteTable) =>
  Object.entries(getTableColumns(table)) as [string, SQLiteColumn][];
const idCol = (table: SQLiteTable) => (table as unknown as { id: SQLiteColumn }).id;
const revCol = (table: SQLiteTable) => (table as unknown as { rev: SQLiteColumn }).rev;

function toWire(table: SQLiteTable, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, column] of columnsOf(table)) out[column.name] = row[key] ?? null;
  return out;
}

/** Рядок із файлу → рядок Drizzle з правильними типами; null — рядок пошкоджений. */
function fromWire(
  table: SQLiteTable,
  wire: Record<string, unknown>,
): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  for (const [key, column] of columnsOf(table)) {
    const raw = wire[column.name];
    let value: unknown = raw ?? null;
    if (value !== null) {
      if (column.dataType === "number") {
        const n = typeof value === "number" ? value : Number(value);
        if (!Number.isFinite(n)) return null;
        value = n;
      } else if (column.dataType === "boolean") {
        value = value === true || value === 1 || value === "1" || value === "true";
      } else value = String(value);
    }
    if (value === null && column.notNull && !column.hasDefault) return null;
    if (value !== null || !column.hasDefault) out[key] = value;
  }
  if (typeof out.id !== "string" || !out.id || typeof out.rev !== "string" || !out.rev) return null;
  return out;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export const backupExport = defineCommand({
  id: "finance.backup.export",
  summary: "Full JSON backup of all synced finance tables (no market cache, no secrets)",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: FinanceCtx): Promise<FinanceBackup> => {
    const { db } = ctx.store;
    const tables: FinanceBackup["tables"] = {};
    for (const name of FINANCE_SYNC_TABLES) {
      const table = tableOf(name);
      const rows = await db
        .select()
        .from(table)
        .orderBy(asc(idCol(table)))
        .all();
      tables[name] = rows.map((r) => toWire(table, r as Record<string, unknown>));
    }
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: ctx.now().toISOString(),
      deviceId: ctx.store.deviceId,
      baseCurrency: (await readSettings(ctx)).baseCurrency,
      tables,
    };
  },
});

const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

export interface ImportTableResult {
  inserted: number;
  updated: number;
  /** Локальний рядок такий самий або новіший — не чіпали. */
  kept: number;
  invalid: number;
}

export interface BackupImportResult extends ImportTableResult {
  tables: Partial<Record<SyncedTableName, ImportTableResult>>;
  /** Таблиці з файлу, яких Finance не відновлює (не `fin_*` або локальні). */
  ignoredTables: string[];
}

/**
 * Відновлення: рядок пишеться, лише якщо його немає або його rev новіший за локальний — тоді
 * з тим самим rev (не новим), щоб і на інших пристроях він не перекрив новіших змін; у
 * `sync_outbox` — щоб синхронізація рознесла відновлене. Не через `createRepository`: той дає
 * новий rev, а це зламало б «новіше перемагає» (рішення 20 у docs/finance/PLAN.md).
 */
export const backupImport = defineCommand({
  id: "finance.backup.import",
  summary: "Restore a finance JSON backup: merge by id, never overwrite newer rows",
  input: z.object({ backup: z.unknown().describe("parsed backup file (finance.backup.export)") }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<BackupImportResult> => {
    const parsed = backupSchema.safeParse(input.backup);
    if (!parsed.success) {
      throw new FinanceError("invalid", "This file is not a finance backup (format/version)");
    }
    const { db } = ctx.store;
    const result: BackupImportResult = {
      inserted: 0,
      updated: 0,
      kept: 0,
      invalid: 0,
      tables: {},
      ignoredTables: [],
    };
    for (const [name, rows] of Object.entries(parsed.data.tables)) {
      if (!isSyncedTableName(name) || !isFinanceTable(name)) {
        result.ignoredTables.push(name);
        continue;
      }
      const table = tableOf(name);
      const stat: ImportTableResult = { inserted: 0, updated: 0, kept: 0, invalid: 0 };
      for (let i = 0; i < rows.length; i += 200) {
        const chunk: Record<string, unknown>[] = [];
        for (const wire of rows.slice(i, i + 200)) {
          const row = fromWire(table, wire);
          if (!row) {
            stat.invalid++;
            continue;
          }
          try {
            // Годинник не відстає від імпортованих rev; rev далеко в майбутньому — помилка.
            ctx.store.clock.receive(String(row.rev));
          } catch {
            stat.invalid++;
            continue;
          }
          chunk.push(row);
        }
        if (chunk.length === 0) continue;
        const ids = chunk.map((r) => r.id as string);
        const local = new Map(
          (
            await db
              .select({ id: idCol(table), rev: revCol(table) })
              .from(table)
              .where(inArray(idCol(table), ids))
              .all()
          ).map((r) => [String(r.id), String(r.rev)]),
        );
        const queries = [];
        for (const row of chunk) {
          const id = row.id as string;
          const rev = row.rev as string;
          const have = local.get(id);
          if (have !== undefined && have >= rev) {
            stat.kept++;
            continue;
          }
          const set: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(row)) if (key !== "id") set[key] = value;
          queries.push(
            db
              .insert(table)
              .values(row as never)
              .onConflictDoUpdate({
                target: idCol(table),
                set,
                setWhere: sql`excluded."rev" > ${revCol(table)}`,
              }),
            db
              .insert(schema.syncOutbox)
              .values({ tableName: name, rowId: id, rev })
              .onConflictDoNothing(),
          );
          if (have === undefined) stat.inserted++;
          else stat.updated++;
          local.set(id, rev);
        }
        if (queries.length > 0) await db.batch(queries as [never, ...never[]]);
      }
      result.tables[name] = stat;
      result.inserted += stat.inserted;
      result.updated += stat.updated;
      result.kept += stat.kept;
      result.invalid += stat.invalid;
    }
    await setMeta(db, META.hlc, ctx.store.clock.tick());
    return result;
  },
});

// ── CSV операцій ─────────────────────────────────────────────────────────

/** Комірка CSV (RFC 4180); текст, що починається з = + - @, — з апострофом (формули в Excel). */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_COLUMNS = [
  "date",
  "kind",
  "account",
  "to_account",
  "category",
  "title",
  "amount",
  "currency",
  "base_amount",
  "base_currency",
  "note",
] as const;

export interface CsvExport {
  filename: string;
  /** UTF-8 з BOM (Excel відкриває кирилицю), рядки CRLF. */
  content: string;
  rows: number;
}

export const exportCsv = defineCommand({
  id: "finance.export.csv",
  summary:
    "Operations as CSV: date, kind, account, category, title, amount, currency, base amount, note",
  input: z.object({
    from: z.string().regex(DATE_RE).optional().describe("YYYY-MM-DD, inclusive"),
    to: z.string().regex(DATE_RE).optional().describe("YYYY-MM-DD, inclusive"),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<CsvExport> => {
    const { db } = ctx.store;
    const { finTx, finAccount, finCategory } = schema;
    const { baseCurrency } = await readSettings(ctx);
    const where = [eq(finTx.isDeleted, false)];
    if (input.from) where.push(gte(finTx.localDate, input.from));
    if (input.to) where.push(lte(finTx.localDate, input.to));
    const txs = await db
      .select()
      .from(finTx)
      .where(and(...where))
      .orderBy(asc(finTx.localDate), asc(finTx.occurredAt))
      .all();
    // Назви — і архівованих/видалених рахунків і категорій: історія лишається читабельною.
    const accounts = new Map(
      (await db.select().from(finAccount).all()).map((a) => [a.id, a.name] as const),
    );
    const categories = await db.select().from(finCategory).all();
    const catName = new Map(categories.map((c) => [c.id, c] as const));
    const categoryPath = (id: string | null) => {
      const c = id ? catName.get(id) : undefined;
      if (!c) return "";
      const parent = c.parentId ? catName.get(c.parentId) : undefined;
      return parent ? `${parent.name} / ${c.name}` : c.name;
    };
    const lines = [CSV_COLUMNS.join(",")];
    for (const tx of txs) {
      lines.push(
        [
          csvCell(tx.localDate),
          csvCell(tx.kind),
          csvCell(accounts.get(tx.accountId) ?? ""),
          csvCell(tx.toAccountId ? (accounts.get(tx.toAccountId) ?? "") : ""),
          csvCell(categoryPath(tx.categoryId)),
          csvCell(tx.title),
          minorToDecimal(tx.amountMinor, tx.currency),
          csvCell(tx.currency),
          minorToDecimal(tx.baseAmountMinor, baseCurrency),
          csvCell(baseCurrency),
          csvCell(tx.note ?? ""),
        ].join(","),
      );
    }
    const stamp = ymd(ctx.now());
    return {
      filename: `finance-${input.from ?? "all"}-${input.to ?? stamp}.csv`,
      content: `﻿${lines.join("\r\n")}\r\n`,
      rows: txs.length,
    };
  },
});

export const backupFilename = (b: Pick<FinanceBackup, "exportedAt">) =>
  `finance-backup-${b.exportedAt.slice(0, 10)}.json`;
