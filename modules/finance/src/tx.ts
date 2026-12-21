import { defineCommand } from "@study/commands";
import { type NewRow, schema } from "@study/db";
import { and, desc, eq, gte, isNotNull, lte, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import {
  type Account,
  type FinanceCtx,
  readSettings,
  repos,
  requireAccount,
  requireCategory,
  type Tx,
  timeZoneOf,
} from "./context";
import { DATE_RE, dayOf, daysInMonth, MONTH_RE, parseWhen } from "./dates";
import { FinanceError } from "./errors";
import { convertMinor, isRate, parseAmount } from "./money";

const { finTx } = schema;

const TX_KINDS = ["expense", "income", "transfer"] as const;
export type TxKind = (typeof TX_KINDS)[number];

const amountInput = z.union([z.string(), z.number()]);
const rateInput = z
  .string()
  .refine(isRate, "decimal rate > 0, e.g. 41.25")
  .describe("units of the base currency per 1 unit of the operation currency");
const whenInput = z
  .union([z.string(), z.number().int()])
  .describe("YYYY-MM-DD, ISO 8601 date-time (without offset = local time) or epoch milliseconds");

function amountOf(
  raw: string | number | undefined,
  minor: number | undefined,
  currency: string,
  what: string,
): number | undefined {
  const v =
    minor ??
    (raw === undefined
      ? undefined
      : parseAmount(typeof raw === "number" ? String(raw) : raw, currency));
  if (v !== undefined && v <= 0) throw new FinanceError("invalid", `${what} must be positive`);
  return v;
}

/** Курс валюти операції до базової: «1» для базової, явний, із `ctx.rates` — або помилка. */
async function resolveFx(
  ctx: FinanceCtx,
  currency: string,
  base: string,
  localDate: string,
  explicit: string | undefined,
): Promise<string> {
  if (currency === base) {
    if (explicit && !/^0*1(\.0*)?$/.test(explicit)) {
      throw new FinanceError(
        "invalid",
        `fxRate must be 1 (or omitted) for ${currency}: it is the base currency`,
      );
    }
    return "1";
  }
  if (explicit) return explicit;
  const r = ctx.rates ? await ctx.rates(currency, base, localDate) : null;
  if (r && isRate(r)) return r;
  throw new FinanceError(
    "invalid",
    `No ${currency}→${base} rate for ${localDate}: pass fxRate (e.g. "41.25")`,
  );
}

interface Draft {
  kind: TxKind;
  accountId: string | undefined;
  amount: string | number | undefined;
  amountMinor: number | undefined;
  currency: string | undefined;
  categoryId: string | null;
  toAccountId: string | null;
  toAmount: string | number | undefined;
  toAmountMinor: number | undefined;
  fxRate: string | undefined;
  title: string | undefined;
  note: string | null;
  counterparty: string | null;
  tag: string | null;
  occurredAt: number;
  localDate: string;
}

/**
 * Перевіряє чернетку й рахує похідні поля (валюта з рахунку, знімок курсу й базової суми,
 * local_date). Валюта операції = валюта рахунку (`decisions` у notes.md).
 */
async function resolveDraft(ctx: FinanceCtx, d: Draft, prev?: Tx): Promise<NewRow<typeof finTx>> {
  const settings = await readSettings(ctx);
  const accountId = d.accountId ?? settings.defaultAccountId;
  if (!accountId) {
    throw new FinanceError("invalid", "accountId is required (no default account: run setup)");
  }
  const account = await requireAccount(ctx, accountId);
  // Архів забороняє лише нові записи на рахунку, а не правку наявних.
  if (account.archived && prev?.accountId !== accountId) {
    throw new FinanceError("invalid", `Account ${account.name} is archived`);
  }
  const currency = account.currency;
  if (d.currency && d.currency !== currency) {
    throw new FinanceError(
      "invalid",
      `Account ${account.name} is in ${currency}, not ${d.currency}: use an account in ${d.currency}`,
    );
  }
  const amountMinor = amountOf(d.amount, d.amountMinor, currency, "Amount");
  if (amountMinor === undefined) throw new FinanceError("invalid", "amount is required");

  let categoryName: string | null = null;
  let toAccount: Account | null = null;
  let toAmountMinor: number | null = null;
  if (d.kind === "transfer") {
    if (d.categoryId) throw new FinanceError("invalid", "Transfers have no category");
    if (!d.toAccountId) throw new FinanceError("invalid", "toAccountId is required for transfers");
    if (d.toAccountId === accountId) {
      throw new FinanceError("invalid", "A transfer needs two different accounts");
    }
    toAccount = await requireAccount(ctx, d.toAccountId);
    if (toAccount.archived && prev?.toAccountId !== toAccount.id) {
      throw new FinanceError("invalid", `Account ${toAccount.name} is archived`);
    }
    toAmountMinor =
      amountOf(d.toAmount, d.toAmountMinor, toAccount.currency, "Received amount") ??
      (toAccount.currency === currency ? amountMinor : null);
    if (toAmountMinor === null) {
      throw new FinanceError(
        "invalid",
        `toAmount is required: ${account.name} is in ${currency}, ${toAccount.name} in ${toAccount.currency}`,
      );
    }
  } else {
    if (d.toAccountId || d.toAmount !== undefined || d.toAmountMinor !== undefined) {
      throw new FinanceError("invalid", "Only transfers have a target account");
    }
    if (d.categoryId) {
      const cat = await requireCategory(ctx, d.categoryId);
      if (cat.kind !== d.kind) {
        throw new FinanceError("invalid", `${cat.name} is an ${cat.kind} category, not ${d.kind}`);
      }
      if (cat.archived && prev?.categoryId !== cat.id) {
        throw new FinanceError("invalid", `Category ${cat.name} is archived`);
      }
      categoryName = cat.name;
    }
  }

  const localDate = d.localDate;
  const fxRate = await resolveFx(ctx, currency, settings.baseCurrency, localDate, d.fxRate);
  const title = d.title?.trim() || categoryName || d.counterparty || "";
  return {
    kind: d.kind,
    amountMinor,
    currency,
    accountId,
    categoryId: d.kind === "transfer" ? null : d.categoryId,
    toAccountId: toAccount?.id ?? null,
    toAmountMinor,
    baseAmountMinor: convertMinor(amountMinor, currency, settings.baseCurrency, fxRate),
    fxRate,
    title,
    note: d.note,
    counterparty: d.counterparty,
    tag: d.tag,
    occurredAt: d.occurredAt,
    localDate,
  };
}

const txFields = {
  accountId: z.string().optional().describe("defaults to the default account"),
  amount: amountInput.optional().describe("in the account currency, e.g. '1 234,56'"),
  amountMinor: z.number().int().optional().describe("same as amount, in minor units"),
  currency: z.string().optional().describe("must match the account currency"),
  toAccountId: z.string().optional().describe("transfers only"),
  toAmount: amountInput.optional().describe("transfers between currencies: amount received"),
  toAmountMinor: z.number().int().optional(),
  fxRate: rateInput.optional(),
  title: z.string().max(200).optional(),
  occurredAt: whenInput.optional().describe("defaults to now"),
};

export const txAdd = defineCommand({
  id: "finance.tx.add",
  summary: "Record an expense, income or transfer",
  input: z.object({
    kind: z.enum(TX_KINDS).default("expense"),
    ...txFields,
    categoryId: z.string().optional(),
    note: z.string().max(2000).optional(),
    counterparty: z.string().max(200).optional(),
    tag: z.string().trim().max(60).optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Tx> => {
    const values = await resolveDraft(ctx, {
      kind: input.kind,
      accountId: input.accountId,
      amount: input.amount,
      amountMinor: input.amountMinor,
      currency: input.currency?.toUpperCase(),
      categoryId: input.categoryId ?? null,
      toAccountId: input.toAccountId ?? null,
      toAmount: input.toAmount,
      toAmountMinor: input.toAmountMinor,
      fxRate: input.fxRate,
      title: input.title,
      note: input.note ?? null,
      counterparty: input.counterparty ?? null,
      tag: input.tag || null,
      ...when(ctx, input.occurredAt ?? ctx.now().getTime()),
    });
    return repos(ctx).txs.insert(values);
  },
});

/**
 * Витрата з наперед відомим id (списання підписки, `finance.sub.charge`): ті самі перевірки й
 * знімок курсу, що й у `tx.add`, плюс `subscription_id`. Момент — 12:00 дня `localDate`.
 */
export async function insertSubscriptionExpense(
  ctx: FinanceCtx,
  input: {
    id: string;
    subscriptionId: string;
    accountId: string;
    amountMinor: number;
    categoryId: string | null;
    title: string;
    note: string | null;
    localDate: string;
    fxRate?: string;
  },
): Promise<Tx> {
  const values = await resolveDraft(ctx, {
    kind: "expense",
    accountId: input.accountId,
    amount: undefined,
    amountMinor: input.amountMinor,
    currency: undefined,
    categoryId: input.categoryId,
    toAccountId: null,
    toAmount: undefined,
    toAmountMinor: undefined,
    fxRate: input.fxRate,
    title: input.title,
    note: input.note,
    counterparty: null,
    tag: null,
    ...when(ctx, input.localDate),
  });
  return repos(ctx).txs.insert({ ...values, id: input.id, subscriptionId: input.subscriptionId });
}

function when(ctx: FinanceCtx, v: string | number) {
  const { ms, localDate } = parseWhen(v, timeZoneOf(ctx));
  return { occurredAt: ms, localDate };
}

async function requireTx(ctx: FinanceCtx, id: string): Promise<Tx> {
  const tx = await repos(ctx).txs.get(id);
  if (!tx) throw new FinanceError("not_found", `Operation ${id} not found`);
  return tx;
}

export const txGet = defineCommand({
  id: "finance.tx.get",
  summary: "Show one operation",
  input: z.object({ id: z.string() }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<Tx> => requireTx(ctx, input.id),
});

/**
 * Назва, підставлена з категорії, не переживає зміну категорії чи типу: інакше «Продукти»
 * лишались би підписом операції, перенесеної в «Кафе». Власна назва зберігається.
 */
async function keptTitle(
  ctx: FinanceCtx,
  prev: Tx,
  kind: TxKind,
  categoryId: string | null | undefined,
): Promise<string | undefined> {
  const sameCategory = categoryId === undefined || categoryId === prev.categoryId;
  if (!prev.categoryId || (kind === prev.kind && sameCategory)) return prev.title;
  const cat = await repos(ctx).categories.get(prev.categoryId);
  return cat && cat.name === prev.title ? undefined : prev.title;
}

export const txUpdate = defineCommand({
  id: "finance.tx.update",
  summary: "Edit an operation; amounts in base currency are recomputed",
  input: z.object({
    id: z.string(),
    kind: z.enum(TX_KINDS).optional(),
    ...txFields,
    toAccountId: z.string().nullable().optional(),
    categoryId: z.string().nullable().optional(),
    note: z.string().max(2000).nullable().optional(),
    counterparty: z.string().max(200).nullable().optional(),
    tag: z.string().trim().max(60).nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Tx> => {
    const prev = await requireTx(ctx, input.id);
    const kind = input.kind ?? prev.kind;
    const accountId = input.accountId ?? prev.accountId;
    const account = await requireAccount(ctx, accountId);
    const sameCurrency = account.currency === prev.currency;
    const amountGiven = input.amount !== undefined || input.amountMinor !== undefined;
    if (!sameCurrency && !amountGiven) {
      throw new FinanceError("invalid", `Give the amount in ${account.currency} for this account`);
    }
    const wasTransfer = prev.kind === "transfer";
    const toAccountId =
      kind === "transfer" ? (input.toAccountId ?? (wasTransfer ? prev.toAccountId : null)) : null;
    const toGiven = input.toAmount !== undefined || input.toAmountMinor !== undefined;
    // У тій самій валюті нова сума — це й нова отримана: інакше лишилась би стара.
    const amount = amountOf(input.amount, input.amountMinor, account.currency, "Amount");
    const target = toAccountId ? await requireAccount(ctx, toAccountId) : null;
    const follows =
      target?.currency === account.currency && (amount ?? prev.amountMinor) !== prev.amountMinor;
    const keepTo =
      kind === "transfer" &&
      wasTransfer &&
      !toGiven &&
      toAccountId === prev.toAccountId &&
      !follows;
    // Без нового часу local_date лишається тим, що був (інший пояс пристрою не зсуває день).
    const at =
      input.occurredAt === undefined
        ? { occurredAt: prev.occurredAt, localDate: prev.localDate }
        : when(ctx, input.occurredAt);
    const values = await resolveDraft(
      ctx,
      {
        kind,
        accountId,
        amount: input.amount,
        amountMinor: amountGiven ? input.amountMinor : prev.amountMinor,
        currency: input.currency?.toUpperCase(),
        categoryId:
          kind === "transfer"
            ? null
            : input.categoryId !== undefined
              ? input.categoryId
              : kind === prev.kind
                ? prev.categoryId
                : null,
        toAccountId,
        toAmount: input.toAmount,
        toAmountMinor: keepTo ? (prev.toAmountMinor ?? undefined) : input.toAmountMinor,
        // Знімок курсу лишається, поки валюта та сама — історія не «пливе».
        fxRate: input.fxRate ?? (sameCurrency ? (prev.fxRate ?? undefined) : undefined),
        title: input.title ?? (await keptTitle(ctx, prev, kind, input.categoryId)),
        note: input.note !== undefined ? input.note : prev.note,
        counterparty: input.counterparty !== undefined ? input.counterparty : prev.counterparty,
        tag: input.tag !== undefined ? input.tag || null : prev.tag,
        ...at,
      },
      prev,
    );
    return (await repos(ctx).txs.update(input.id, values)) as Tx;
  },
});

export const txDelete = defineCommand({
  id: "finance.tx.delete",
  summary: "Delete an operation (soft delete, synced to other devices)",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: FinanceCtx) => {
    await requireTx(ctx, input.id);
    await repos(ctx).txs.remove(input.id);
    return { id: input.id, deleted: true };
  },
});

export interface DayTotals {
  expenseMinor: number;
  incomeMinor: number;
}

export interface TxDay {
  /** YYYY-MM-DD */
  date: string;
  /** Суми дня в базовій валюті; перекази не входять. */
  totals: DayTotals;
  items: Tx[];
}

export interface TxListResult {
  baseCurrency: string;
  count: number;
  totals: DayTotals;
  days: TxDay[];
}

/** Чи є текст `q` (без регістру) у назві, нотатці, контрагенті чи тегу операції. */
export function txMatches(
  tx: Pick<Tx, "title" | "note" | "counterparty" | "tag">,
  q: string,
): boolean {
  const needle = q.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [tx.title, tx.note, tx.counterparty, tx.tag]
    .filter(Boolean)
    .join("\n")
    .toLocaleLowerCase()
    .includes(needle);
}

/** Операції (від найновішої) → дні з сумами й загальний підсумок; перекази в суми не входять. */
export function groupByDay(rows: readonly Tx[]): Omit<TxListResult, "baseCurrency"> {
  const totals: DayTotals = { expenseMinor: 0, incomeMinor: 0 };
  // Map, а не «останній день»: записи з інших поясів можуть мати local_date не по порядку.
  const byDate = new Map<string, TxDay>();
  for (const r of rows) {
    let day = byDate.get(r.localDate);
    if (!day) {
      day = { date: r.localDate, totals: { expenseMinor: 0, incomeMinor: 0 }, items: [] };
      byDate.set(r.localDate, day);
    }
    day.items.push(r);
    if (r.kind === "expense") {
      day.totals.expenseMinor += r.baseAmountMinor;
      totals.expenseMinor += r.baseAmountMinor;
    } else if (r.kind === "income") {
      day.totals.incomeMinor += r.baseAmountMinor;
      totals.incomeMinor += r.baseAmountMinor;
    }
  }
  const days = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
  return { count: rows.length, totals, days };
}

export const txList = defineCommand({
  id: "finance.tx.list",
  summary: "List operations, newest first, grouped by day with day totals in base currency",
  input: z.object({
    kind: z.enum(TX_KINDS).optional(),
    month: z.string().regex(MONTH_RE, "YYYY-MM").optional(),
    from: z.string().regex(DATE_RE, "YYYY-MM-DD").optional(),
    to: z.string().regex(DATE_RE, "YYYY-MM-DD").optional(),
    accountId: z.string().optional(),
    categoryId: z.string().optional(),
    tag: z.string().optional(),
    subscriptionId: z.string().optional().describe("charges recorded by this subscription"),
    q: z.string().optional().describe("text in title, note, counterparty or tag"),
    limit: z.number().int().positive().max(5000).optional(),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<TxListResult> => {
    if (input.month && (input.from || input.to)) {
      throw new FinanceError("invalid", "Use either month or from/to");
    }
    const where: SQL[] = [eq(finTx.isDeleted, false)];
    if (input.kind) where.push(eq(finTx.kind, input.kind));
    const from = input.month ? dayOf(input.month, 1) : input.from;
    const to = input.month ? dayOf(input.month, daysInMonth(input.month)) : input.to;
    if (from) where.push(gte(finTx.localDate, from));
    if (to) where.push(lte(finTx.localDate, to));
    if (input.accountId) {
      where.push(
        or(eq(finTx.accountId, input.accountId), eq(finTx.toAccountId, input.accountId)) as SQL,
      );
    }
    if (input.categoryId) where.push(eq(finTx.categoryId, input.categoryId));
    if (input.tag) where.push(eq(finTx.tag, input.tag));
    if (input.subscriptionId) where.push(eq(finTx.subscriptionId, input.subscriptionId));
    let rows = (await ctx.store.db
      .select()
      .from(finTx)
      .where(and(...where))
      .orderBy(desc(finTx.occurredAt), desc(finTx.id))
      .all()) as Tx[];
    const q = input.q;
    if (q) rows = rows.filter((r) => txMatches(r, q));
    if (input.limit) rows = rows.slice(0, input.limit);

    const { baseCurrency } = await readSettings(ctx);
    return { baseCurrency, ...groupByDay(rows) };
  },
});

export interface TagInfo {
  tag: string;
  count: number;
  /** Остання дата операції з тегом (YYYY-MM-DD). */
  lastDate: string;
  /** Витрати й доходи з тегом у базовій валюті, за весь час. */
  expenseMinor: number;
  incomeMinor: number;
}

export const tagList = defineCommand({
  id: "finance.tag.list",
  summary: "List operation tags with counts and totals, most recently used first",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: FinanceCtx): Promise<TagInfo[]> => {
    const rows = (await ctx.store.db
      .select()
      .from(finTx)
      .where(and(eq(finTx.isDeleted, false), isNotNull(finTx.tag)))
      .all()) as Tx[];
    const map = new Map<string, TagInfo>();
    for (const r of rows) {
      if (!r.tag) continue;
      const cur = map.get(r.tag) ?? {
        tag: r.tag,
        count: 0,
        lastDate: r.localDate,
        expenseMinor: 0,
        incomeMinor: 0,
      };
      cur.count += 1;
      if (r.localDate > cur.lastDate) cur.lastDate = r.localDate;
      if (r.kind === "expense") cur.expenseMinor += r.baseAmountMinor;
      if (r.kind === "income") cur.incomeMinor += r.baseAmountMinor;
      map.set(r.tag, cur);
    }
    return [...map.values()].sort(
      (a, b) => b.lastDate.localeCompare(a.lastDate) || a.tag.localeCompare(b.tag),
    );
  },
});
