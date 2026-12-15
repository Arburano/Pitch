import { defineCommand } from "@study/commands";
import { z } from "zod";
import {
  currencySchema,
  type FinanceCtx,
  type Holding,
  readSettings,
  repos,
  requireAccount,
  type Tx,
  timeZoneOf,
} from "./context";
import { localDateOf } from "./dates";
import { decToString, isPositiveDecimal, mulToMinor, normalizeDecimal, parseDec } from "./decimal";
import { FinanceError } from "./errors";
import { convertMinor, isCrypto, isRate, parseAmount } from "./money";
import { txAdd } from "./tx";
import { rateToBase } from "./valuation";

export const HOLDING_ASSETS = ["stock", "etf", "fund", "crypto", "bond"] as const;
export type HoldingAsset = (typeof HOLDING_ASSETS)[number];

const symbolInput = z
  .string()
  .trim()
  .min(1)
  .max(24)
  .regex(/^[A-Za-z0-9.\-=^]+$/, "ticker like VOO, BRK-B, BTC")
  .transform((s) => s.toUpperCase());

const quantityInput = z
  .union([z.string(), z.number()])
  .transform((v, c) => {
    try {
      const s = normalizeDecimal(typeof v === "number" ? v.toFixed(8) : v);
      if (isPositiveDecimal(s)) return s;
    } catch {
      // нижче — помилка
    }
    c.addIssue({ code: "custom", message: "quantity must be a positive decimal, e.g. 1.5" });
    return z.NEVER;
  })
  .describe("decimal string, e.g. '1.5' or '0.031'");

const amountInput = z.union([z.string(), z.number()]);
const toStr = (v: string | number) => (typeof v === "number" ? String(v) : v);

/** Валюта позиції: задана, або USD для крипти, або валюта рахунку. */
const defaultCurrency = (asset: HoldingAsset, accountCurrency: string) =>
  asset === "crypto" && isCrypto(accountCurrency) ? "USD" : accountCurrency;

async function requireHolding(ctx: FinanceCtx, id: string): Promise<Holding> {
  const h = await repos(ctx).holdings.get(id);
  if (!h) throw new FinanceError("not_found", `Holding ${id} not found`);
  return h;
}

/** Жива позиція з тим самим тикером на рахунку (дублікати з двох пристроїв — найновіша за rev). */
async function findHolding(ctx: FinanceCtx, accountId: string, symbol: string) {
  const all = (await repos(ctx).holdings.list()).filter(
    (h) => h.accountId === accountId && h.symbol === symbol,
  );
  return all.sort((a, b) => (a.rev < b.rev ? 1 : -1))[0] ?? null;
}

function costOf(
  input: { cost?: string | number | null; costMinor?: number | null },
  currency: string,
): number | null | undefined {
  if (input.costMinor !== undefined) return input.costMinor;
  if (input.cost === undefined) return undefined;
  if (input.cost === null) return null;
  return parseAmount(toStr(input.cost), currency);
}

export const holdingList = defineCommand({
  id: "finance.holding.list",
  summary: "List investment holdings (ticker, quantity, cost) on all or one account",
  input: z.object({ accountId: z.string().optional() }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<Holding[]> =>
    (await repos(ctx).holdings.list())
      .filter((h) => !input.accountId || h.accountId === input.accountId)
      .sort((a, b) => a.symbol.localeCompare(b.symbol)),
});

export const holdingAdd = defineCommand({
  id: "finance.holding.add",
  summary: "Add a holding (stock, ETF, fund, bond or crypto) to a broker or crypto account",
  input: z.object({
    accountId: z.string(),
    symbol: symbolInput,
    asset: z.enum(HOLDING_ASSETS).default("stock"),
    quantity: quantityInput,
    cost: amountInput.optional().describe("total cost in the holding currency, e.g. '1 520,40'"),
    costMinor: z.number().int().min(0).optional(),
    currency: currencySchema.optional().describe("price currency; defaults to the account's"),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Holding> => {
    const account = await requireAccount(ctx, input.accountId);
    if (await findHolding(ctx, account.id, input.symbol)) {
      throw new FinanceError(
        "conflict",
        `${input.symbol} is already on ${account.name}: use finance.holding.buy or update`,
      );
    }
    const currency = input.currency ?? defaultCurrency(input.asset, account.currency);
    return repos(ctx).holdings.insert({
      accountId: account.id,
      symbol: input.symbol,
      asset: input.asset,
      quantity: input.quantity,
      costMinor: costOf(input, currency) ?? null,
      currency,
    });
  },
});

export const holdingUpdate = defineCommand({
  id: "finance.holding.update",
  summary: "Change a holding's quantity, cost, currency, ticker or asset type",
  input: z.object({
    id: z.string(),
    symbol: symbolInput.optional(),
    asset: z.enum(HOLDING_ASSETS).optional(),
    quantity: quantityInput.optional(),
    cost: amountInput.nullable().optional(),
    costMinor: z.number().int().min(0).nullable().optional(),
    currency: currencySchema.optional(),
    accountId: z.string().optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Holding> => {
    const prev = await requireHolding(ctx, input.id);
    if (input.accountId) await requireAccount(ctx, input.accountId);
    const currency = input.currency ?? prev.currency;
    const patch: Partial<Holding> = {};
    if (input.symbol !== undefined) patch.symbol = input.symbol;
    if (input.asset !== undefined) patch.asset = input.asset;
    if (input.quantity !== undefined) patch.quantity = input.quantity;
    if (input.currency !== undefined) patch.currency = input.currency;
    if (input.accountId !== undefined) patch.accountId = input.accountId;
    const cost = costOf(input, currency);
    if (cost !== undefined) patch.costMinor = cost;
    return (await repos(ctx).holdings.update(input.id, patch)) as Holding;
  },
});

export const holdingDelete = defineCommand({
  id: "finance.holding.delete",
  summary: "Remove a holding (sold or entered by mistake; soft delete, synced)",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: FinanceCtx) => {
    await requireHolding(ctx, input.id);
    await repos(ctx).holdings.remove(input.id);
    return { id: input.id, deleted: true };
  },
});

export interface BuyResult {
  holding: Holding;
  /** Переказ з рахунку оплати на рахунок позиції; null — оплачено з вільних грошей рахунку. */
  tx: Tx | null;
}

/**
 * Купівля: додає кількість і собівартість до позиції (або створює її). Гроші:
 * - без `payFromAccountId` — з вільних грошей рахунку позиції (вони зменшуються на собівартість,
 *   окремої операції немає — див. `cashOf` у valuation.ts);
 * - з `payFromAccountId` — ще й переказ з того рахунку на рахунок позиції на ту саму суму
 *   (поповнення), тож вільні гроші брокера не змінюються, а картка зменшується.
 */
export const holdingBuy = defineCommand({
  id: "finance.holding.buy",
  summary:
    "Buy: add quantity and cost to a holding (creates it), optionally paying by transfer from another account",
  input: z.object({
    accountId: z.string().describe("broker or crypto account that keeps the holding"),
    symbol: symbolInput,
    asset: z.enum(HOLDING_ASSETS).default("stock"),
    quantity: quantityInput,
    price: z
      .union([z.string(), z.number()])
      .optional()
      .describe("price per unit in the holding currency; or give cost"),
    cost: amountInput.optional().describe("total cost in the holding currency"),
    costMinor: z.number().int().min(0).optional(),
    currency: currencySchema.optional(),
    payFromAccountId: z.string().optional().describe("record a transfer from this account"),
    payAmount: amountInput
      .optional()
      .describe("amount taken from payFromAccountId in its currency (if it differs)"),
    occurredAt: z.union([z.string(), z.number().int()]).optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<BuyResult> => {
    const account = await requireAccount(ctx, input.accountId);
    const existing = await findHolding(ctx, account.id, input.symbol);
    const currency =
      input.currency ?? existing?.currency ?? defaultCurrency(input.asset, account.currency);
    let cost = costOf(input, currency);
    if (cost === undefined && input.price !== undefined) {
      const price = normalizeDecimal(toStr(input.price));
      if (!isPositiveDecimal(price)) throw new FinanceError("invalid", "price must be positive");
      cost = mulToMinor([input.quantity, price], currency);
    }
    if (cost === undefined || cost === null) {
      throw new FinanceError("invalid", "Give price or cost of the purchase");
    }

    let tx: Tx | null = null;
    if (input.payFromAccountId) {
      const from = await requireAccount(ctx, input.payFromAccountId);
      // Скільки списати з рахунку оплати (у його валюті) і скільки прийде на рахунок позиції.
      const { baseCurrency } = await readSettings(ctx);
      const today = localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
      const convert = async (minor: number, cur: string, to: string): Promise<number> => {
        if (cur === to) return minor;
        const r = ctx.rates ? await ctx.rates(cur, to, today) : null;
        if (r && isRate(r)) return convertMinor(minor, cur, to, r);
        // Через базову валюту (останні відомі курси).
        const a = await rateToBase(ctx, cur, baseCurrency, today);
        const b = await rateToBase(ctx, to, baseCurrency, today);
        if (!a || !b) {
          throw new FinanceError("invalid", `No ${cur}→${to} rate: pass payAmount in ${to}`);
        }
        return convertMinor(convertMinor(minor, cur, baseCurrency, a), baseCurrency, to, b);
      };
      const received = await convert(cost, currency, account.currency);
      const paid =
        input.payAmount !== undefined
          ? parseAmount(toStr(input.payAmount), from.currency)
          : await convert(cost, currency, from.currency);
      tx = await txAdd.run(
        txAdd.input.parse({
          kind: "transfer",
          accountId: from.id,
          toAccountId: account.id,
          amountMinor: paid,
          ...(from.currency !== account.currency ? { toAmountMinor: received } : {}),
          title: `${input.symbol} × ${input.quantity}`,
          ...(input.occurredAt !== undefined ? { occurredAt: input.occurredAt } : {}),
        }),
        ctx,
      );
    }

    const { holdings } = repos(ctx);
    let holding: Holding;
    if (existing) {
      const qty = decToString(
        (() => {
          const a = parseDec(existing.quantity);
          const b = parseDec(input.quantity);
          const s = Math.max(a.scale, b.scale);
          return {
            int: a.int * 10n ** BigInt(s - a.scale) + b.int * 10n ** BigInt(s - b.scale),
            scale: s,
          };
        })(),
      );
      // Собівартість додається, лише якщо обидві в одній валюті й відома попередня.
      const sameCur = existing.currency === currency;
      holding = (await holdings.update(existing.id, {
        quantity: qty,
        costMinor: sameCur && existing.costMinor !== null ? existing.costMinor + cost : null,
      })) as Holding;
    } else {
      holding = await holdings.insert({
        accountId: account.id,
        symbol: input.symbol,
        asset: input.asset,
        quantity: input.quantity,
        costMinor: cost,
        currency,
      });
    }
    return { holding, tx };
  },
});
