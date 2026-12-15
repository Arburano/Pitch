import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import {
  type Account,
  type Category,
  currencySchema,
  type FinanceCtx,
  readSettings,
  repos,
  requireAccount,
  requireCategory,
  SETTINGS,
  type SettingKey,
  writeSetting,
} from "./context";
import { FinanceError } from "./errors";
import { parseAmount } from "./money";

const { finTx } = schema;

const amountInput = z.union([z.string(), z.number()]);
const toAmountString = (v: string | number) => (typeof v === "number" ? String(v) : v);

const ACCOUNT_KINDS = ["card", "cash", "deposit", "broker", "crypto", "other"] as const;

export interface AccountWithBalance extends Account {
  /** Поточний баланс у валюті рахунку: залишок на старті ± операції й перекази. */
  balanceMinor: number;
}

async function txCountWhere(ctx: FinanceCtx, where: SQL) {
  const row = await ctx.store.db
    .select({ n: sql<number>`count(*)` })
    .from(finTx)
    .where(and(eq(finTx.isDeleted, false), where))
    .get();
  return Number(row?.n ?? 0);
}

async function balances(ctx: FinanceCtx): Promise<Map<string, number>> {
  const live = eq(finTx.isDeleted, false);
  const out = await ctx.store.db
    .select({
      id: finTx.accountId,
      kind: finTx.kind,
      sum: sql<number>`coalesce(sum(${finTx.amountMinor}), 0)`,
    })
    .from(finTx)
    .where(live)
    .groupBy(finTx.accountId, finTx.kind)
    .all();
  const incoming = await ctx.store.db
    .select({
      id: finTx.toAccountId,
      sum: sql<number>`coalesce(sum(coalesce(${finTx.toAmountMinor}, ${finTx.amountMinor})), 0)`,
    })
    .from(finTx)
    .where(and(live, eq(finTx.kind, "transfer")))
    .groupBy(finTx.toAccountId)
    .all();
  const map = new Map<string, number>();
  const add = (id: string | null, v: number) => {
    if (id) map.set(id, (map.get(id) ?? 0) + v);
  };
  for (const r of out) add(r.id, r.kind === "income" ? Number(r.sum) : -Number(r.sum));
  for (const r of incoming) add(r.id, Number(r.sum));
  return map;
}

/** Рахунки з поточними балансами (у валюті рахунку), за `sort`, потім за назвою. */
export async function accountsWithBalances(
  ctx: FinanceCtx,
  includeArchived: boolean,
): Promise<AccountWithBalance[]> {
  const all = await repos(ctx).accounts.list();
  const bal = await balances(ctx);
  return all
    .filter((a) => includeArchived || !a.archived)
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
    .map((a) => ({ ...a, balanceMinor: a.openingBalanceMinor + (bal.get(a.id) ?? 0) }));
}

export const accountList = defineCommand({
  id: "finance.account.list",
  summary: "List accounts with current balances in their own currency",
  input: z.object({ includeArchived: z.boolean().default(false) }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<AccountWithBalance[]> =>
    accountsWithBalances(ctx, input.includeArchived),
});

const accountFields = {
  name: z.string().trim().min(1).max(80),
  kind: z.enum(ACCOUNT_KINDS),
  institution: z.string().max(80).nullable(),
  icon: z.string().min(1).max(40),
  sort: z.number().int(),
  rateBp: z.number().int().min(0).nullable().describe("deposit rate in basis points"),
  maturesOn: z.iso.date().nullable(),
};

export const accountAdd = defineCommand({
  id: "finance.account.add",
  summary: "Add an account (card, cash, deposit, broker, crypto) with an opening balance",
  input: z.object({
    ...accountFields,
    kind: accountFields.kind.default("card"),
    currency: currencySchema.optional().describe("ISO code; defaults to the base currency"),
    openingBalance: amountInput.optional().describe("e.g. '1 234,56'"),
    openingBalanceMinor: z.number().int().optional(),
    institution: accountFields.institution.optional(),
    icon: accountFields.icon.optional(),
    sort: accountFields.sort.optional(),
    rateBp: accountFields.rateBp.optional(),
    maturesOn: accountFields.maturesOn.optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Account> => {
    const currency = input.currency ?? (await readSettings(ctx)).baseCurrency;
    const opening =
      input.openingBalanceMinor ??
      (input.openingBalance === undefined
        ? 0
        : parseAmount(toAmountString(input.openingBalance), currency));
    return repos(ctx).accounts.insert({
      name: input.name,
      kind: input.kind,
      currency,
      openingBalanceMinor: opening,
      institution: input.institution ?? null,
      ...(input.icon ? { icon: input.icon } : {}),
      ...(input.sort !== undefined ? { sort: input.sort } : {}),
      rateBp: input.rateBp ?? null,
      maturesOn: input.maturesOn ?? null,
    });
  },
});

export const accountUpdate = defineCommand({
  id: "finance.account.update",
  summary: "Change an account's name, kind, currency (only while unused) or opening balance",
  input: z.object({
    id: z.string(),
    name: accountFields.name.optional(),
    kind: accountFields.kind.optional(),
    currency: currencySchema.optional(),
    openingBalance: amountInput.optional(),
    openingBalanceMinor: z.number().int().optional(),
    institution: accountFields.institution.optional(),
    icon: accountFields.icon.optional(),
    sort: accountFields.sort.optional(),
    rateBp: accountFields.rateBp.optional(),
    maturesOn: accountFields.maturesOn.optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Account> => {
    const acc = await requireAccount(ctx, input.id);
    const { id, openingBalance, openingBalanceMinor, ...rest } = input;
    const currency = rest.currency ?? acc.currency;
    if (currency !== acc.currency) {
      const used =
        (await txCountWhere(ctx, eq(finTx.accountId, id))) +
        (await txCountWhere(ctx, eq(finTx.toAccountId, id)));
      if (used) {
        throw new FinanceError(
          "conflict",
          `Account ${acc.name} already has ${used} operations: its currency cannot change`,
        );
      }
    }
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rest)) if (v !== undefined) patch[k] = v;
    if (openingBalanceMinor !== undefined) patch.openingBalanceMinor = openingBalanceMinor;
    else if (openingBalance !== undefined) {
      patch.openingBalanceMinor = parseAmount(toAmountString(openingBalance), currency);
    }
    return (await repos(ctx).accounts.update(id, patch)) as Account;
  },
});

export const accountArchive = defineCommand({
  id: "finance.account.archive",
  summary: "Archive an account (hidden from pickers, history kept) or restore it",
  input: z.object({ id: z.string(), archived: z.boolean().default(true) }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Account> => {
    await requireAccount(ctx, input.id);
    return (await repos(ctx).accounts.update(input.id, { archived: input.archived })) as Account;
  },
});

// ── Категорії ────────────────────────────────────────────────────────────

const categoryFields = {
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["expense", "income"]),
  icon: z.string().min(1).max(40),
  colorSlot: z.number().int().min(1).max(8).describe("palette slot --c-cat-1..8"),
  parentId: z.string().nullable(),
  sort: z.number().int(),
  archived: z.boolean(),
};

const sortCategories = (a: Category, b: Category) =>
  a.kind.localeCompare(b.kind) || a.sort - b.sort || a.name.localeCompare(b.name);

export const categoryList = defineCommand({
  id: "finance.category.list",
  summary: "List expense and income categories",
  input: z.object({
    kind: categoryFields.kind.optional(),
    includeArchived: z.boolean().default(false),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<Category[]> =>
    (await repos(ctx).categories.list())
      .filter(
        (c) => (!input.kind || c.kind === input.kind) && (input.includeArchived || !c.archived),
      )
      .sort(sortCategories),
});

/** Ім'я категорії унікальне в межах kind серед не видалених (зокрема архівованих), без регістру. */
async function checkUniqueName(ctx: FinanceCtx, name: string, kind: string, selfId?: string) {
  const key = name.trim().toLocaleLowerCase();
  const clash = (await repos(ctx).categories.list()).find(
    (c) => c.id !== selfId && c.kind === kind && c.name.trim().toLocaleLowerCase() === key,
  );
  if (clash) throw new FinanceError("conflict", `Category ${clash.name} already exists`);
}

async function checkParent(ctx: FinanceCtx, parentId: string, kind: string, selfId?: string) {
  if (parentId === selfId) throw new FinanceError("invalid", "A category cannot be its own parent");
  const parent = await requireCategory(ctx, parentId);
  if (parent.kind !== kind) {
    throw new FinanceError("invalid", `Parent ${parent.name} is a ${parent.kind} category`);
  }
}

export const categoryAdd = defineCommand({
  id: "finance.category.add",
  summary: "Add an expense or income category",
  input: z.object({
    name: categoryFields.name,
    kind: categoryFields.kind,
    icon: categoryFields.icon.optional(),
    colorSlot: categoryFields.colorSlot.optional(),
    parentId: categoryFields.parentId.optional(),
    sort: categoryFields.sort.optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Category> => {
    const { categories } = repos(ctx);
    const existing = await categories.list();
    await checkUniqueName(ctx, input.name, input.kind);
    if (input.parentId) await checkParent(ctx, input.parentId, input.kind);
    const sameKind = existing.filter((c) => c.kind === input.kind);
    return categories.insert({
      name: input.name,
      kind: input.kind,
      icon: input.icon ?? "tag",
      colorSlot: input.colorSlot ?? (sameKind.length % 8) + 1,
      parentId: input.parentId ?? null,
      sort: input.sort ?? Math.max(-1, ...sameKind.map((c) => c.sort)) + 1,
    });
  },
});

export const categoryUpdate = defineCommand({
  id: "finance.category.update",
  summary: "Rename, recolor, reorder or archive a category (kind changes only while unused)",
  input: z.object({
    id: z.string(),
    name: categoryFields.name.optional(),
    kind: categoryFields.kind.optional(),
    icon: categoryFields.icon.optional(),
    colorSlot: categoryFields.colorSlot.optional(),
    parentId: categoryFields.parentId.optional(),
    sort: categoryFields.sort.optional(),
    archived: categoryFields.archived.optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Category> => {
    const cat = await requireCategory(ctx, input.id);
    const { id, ...rest } = input;
    const kind = rest.kind ?? cat.kind;
    if (kind !== cat.kind) {
      const used = await txCountWhere(ctx, eq(finTx.categoryId, id));
      if (used) {
        throw new FinanceError(
          "conflict",
          `Category ${cat.name} is used by ${used} operations: its kind cannot change`,
        );
      }
    }
    if (rest.name !== undefined || kind !== cat.kind) {
      await checkUniqueName(ctx, rest.name ?? cat.name, kind, id);
    }
    if (rest.parentId) await checkParent(ctx, rest.parentId, kind, id);
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rest)) if (v !== undefined) patch[k] = v;
    return (await repos(ctx).categories.update(id, patch)) as Category;
  },
});

// ── Налаштування ─────────────────────────────────────────────────────────

export const settingsGet = defineCommand({
  id: "finance.settings.get",
  summary:
    "Show finance settings: base currency, locale, default account, FX source, reminders, budget alerts",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: FinanceCtx) => readSettings(ctx),
});

export const settingsSet = defineCommand({
  id: "finance.settings.set",
  summary:
    "Change one finance setting (baseCurrency, locale, defaultAccountId, fxSource, remindersEnabled, remindDaysDefault, budgetAlerts)",
  input: z.object({
    key: z.enum(Object.keys(SETTINGS) as [SettingKey, ...SettingKey[]]),
    value: z.unknown().describe("JSON value for the key"),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx) => {
    if (input.key === "baseCurrency") {
      const next = currencySchema.safeParse(input.value);
      const current = (await readSettings(ctx)).baseCurrency;
      if (next.success && next.data !== current) {
        const n = await txCountWhere(ctx, eq(finTx.isDeleted, false));
        if (n) {
          throw new FinanceError(
            "conflict",
            `Base currency cannot change: ${n} operations keep amounts in ${current}`,
          );
        }
      }
    }
    if (input.key === "defaultAccountId" && typeof input.value === "string") {
      await requireAccount(ctx, input.value);
    }
    await writeSetting(ctx, input.key, input.value);
    return readSettings(ctx);
  },
});
