import { defineCommand } from "@study/commands";
import { z } from "zod";
import { accountsWithBalances } from "./catalog";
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
import { localDateOf, parseWhen } from "./dates";
import { decToString, isPositiveDecimal, mulToMinor, normalizeDecimal, parseDec } from "./decimal";
import { FinanceError } from "./errors";
import { divRoundHalfEven, isCrypto, parseAmount } from "./money";
import { txAdd } from "./tx";
import { cashOf, converter, rateToBase } from "./valuation";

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

/** a ± b точно, десятковим рядком. */
function addQty(a: string, b: string, sign: 1n | -1n): string {
  const x = parseDec(a);
  const y = parseDec(b);
  const scale = Math.max(x.scale, y.scale);
  return decToString({
    int: x.int * 10n ** BigInt(scale - x.scale) + sign * y.int * 10n ** BigInt(scale - y.scale),
    scale,
  });
}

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
      const today = localDateOf(ctx.now().getTime(), timeZoneOf(ctx));
      const convert = await converter(ctx, today, "pass payAmount");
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
      const qty = addQty(existing.quantity, input.quantity, 1n);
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

/** Собівартість проданої частки: cost × sold / held (одне банківське округлення). */
export function soldCostMinor(costMinor: number, sold: string, held: string): number {
  const s = parseDec(sold);
  const h = parseDec(held);
  const num = BigInt(costMinor) * s.int * 10n ** BigInt(h.scale);
  return Number(divRoundHalfEven(num, h.int * 10n ** BigInt(s.scale)));
}

export interface SellResult {
  /** Позиція після продажу; null — продано все. */
  holding: Holding | null;
  /** Валюта сум нижче — валюта позиції. */
  currency: string;
  proceedsMinor: number;
  /** Собівартість проданої частки; null — невідома. */
  costMinor: number | null;
  /** Прибуток (+) чи збиток (−); null — собівартість невідома. */
  gainMinor: number | null;
  /** Дохід або витрата на суму результату на рахунку позиції; null — результат 0 чи невідомий. */
  resultTx: Tx | null;
  /** Переказ виручки на `toAccountId`; null — лишилась вільними коштами рахунку. */
  transferTx: Tx | null;
}

/**
 * Продаж: зменшує кількість і собівартість (пропорційно), виручка стає вільними коштами рахунку.
 *
 * Вільні кошти = баланс − собівартість позицій (`cashOf`), тож собівартість «повертається» сама,
 * а різницю (прибуток чи збиток) записуємо операцією дохід/витрата — її видно в журналі. Якщо
 * позицію внесли без поповнення рахунку, або її собівартість невідома чи в іншій валюті, баланс
 * цих грошей не знає: бракує внесеного — його додаємо до залишку на старті. Інваріант:
 * вільні кошти після продажу = вільні кошти до нього + виручка.
 */
export const holdingSell = defineCommand({
  id: "finance.holding.sell",
  summary:
    "Sell a holding or part of it: lowers quantity and cost, records the gain or loss, proceeds become free cash or go to another account",
  input: z.object({
    id: z.string(),
    quantity: quantityInput,
    price: z
      .union([z.string(), z.number()])
      .optional()
      .describe("price per unit in the holding currency; or give proceeds"),
    proceeds: amountInput.optional().describe("total received in the holding currency"),
    toAccountId: z.string().optional().describe("transfer the proceeds to this account"),
    toAmount: amountInput
      .optional()
      .describe("amount received on toAccountId in its currency (if it differs)"),
    title: z.string().max(200).optional().describe("title of the recorded operations"),
    occurredAt: z.union([z.string(), z.number().int()]).optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<SellResult> => {
    // Усе, що може не вийти (курс, дата, рахунок), перевіряємо до першого запису.
    const h = await requireHolding(ctx, input.id);
    const left = addQty(h.quantity, input.quantity, -1n);
    if (left.startsWith("-")) {
      throw new FinanceError("invalid", `Only ${h.quantity} ${h.symbol} to sell`);
    }
    const all = left === "0";
    let proceeds: number;
    if (input.proceeds !== undefined) {
      proceeds = parseAmount(toStr(input.proceeds), h.currency);
    } else if (input.price !== undefined) {
      const price = normalizeDecimal(toStr(input.price));
      if (!isPositiveDecimal(price)) throw new FinanceError("invalid", "price must be positive");
      proceeds = mulToMinor([input.quantity, price], h.currency);
    } else {
      throw new FinanceError("invalid", "Give price or proceeds of the sale");
    }
    if (proceeds <= 0) throw new FinanceError("invalid", "Proceeds must be positive");

    const account = (await accountsWithBalances(ctx, true)).find((a) => a.id === h.accountId);
    if (!account) throw new FinanceError("not_found", `Account ${h.accountId} not found`);
    if (account.archived) {
      throw new FinanceError("invalid", `Account ${account.name} is archived`);
    }
    const target = input.toAccountId ? await requireAccount(ctx, input.toAccountId) : null;
    if (target?.id === account.id) {
      throw new FinanceError("invalid", "toAccountId must be another account");
    }
    if (target?.archived) throw new FinanceError("invalid", `Account ${target.name} is archived`);
    const when = parseWhen(input.occurredAt ?? ctx.now().getTime(), timeZoneOf(ctx));

    const cost =
      h.costMinor === null
        ? null
        : all
          ? h.costMinor
          : soldCostMinor(h.costMinor, input.quantity, h.quantity);
    const convert = await converter(ctx, when.localDate, "set toAmount");
    const proceedsAcc = await convert(proceeds, h.currency, account.currency);
    const gainAcc =
      cost === null ? 0 : proceedsAcc - (await convert(cost, h.currency, account.currency));

    const { holdings, accounts } = repos(ctx);
    const own = (await holdings.list()).filter((x) => x.accountId === account.id);
    const sameCost = own
      .filter((x) => x.currency === account.currency)
      .reduce((a, x) => a + (x.costMinor ?? 0), 0);
    const sameCostAfter = sameCost - (h.currency === account.currency ? (cost ?? 0) : 0);
    const missing =
      cashOf(account, own) + proceedsAcc - (account.balanceMinor + gainAcc - sameCostAfter);

    let received: number | undefined;
    if (target && target.currency !== account.currency) {
      received =
        input.toAmount !== undefined
          ? parseAmount(toStr(input.toAmount), target.currency)
          : await convert(proceeds, h.currency, target.currency);
      if (received <= 0) throw new FinanceError("invalid", "Received amount must be positive");
    }
    const { baseCurrency } = await readSettings(ctx);
    const fxRate =
      gainAcc !== 0 || target
        ? await rateToBase(ctx, account.currency, baseCurrency, when.localDate)
        : "1";
    if (!fxRate) {
      throw new FinanceError("invalid", `No ${account.currency}→${baseCurrency} rate for the sale`);
    }

    const title = input.title?.trim() || `${h.symbol} × ${input.quantity}`;
    const record = (fields: Record<string, unknown>) =>
      txAdd.run(
        txAdd.input.parse({
          accountId: account.id,
          title,
          fxRate,
          ...(input.occurredAt !== undefined ? { occurredAt: input.occurredAt } : {}),
          ...fields,
        }),
        ctx,
      );
    let holding: Holding | null = null;
    if (all) await holdings.remove(h.id);
    else {
      holding = (await holdings.update(h.id, {
        quantity: left,
        costMinor: h.costMinor === null || cost === null ? null : h.costMinor - cost,
      })) as Holding;
    }
    if (missing !== 0) {
      await accounts.update(account.id, {
        openingBalanceMinor: account.openingBalanceMinor + missing,
      });
    }
    const resultTx =
      gainAcc === 0
        ? null
        : await record({
            kind: gainAcc > 0 ? "income" : "expense",
            amountMinor: Math.abs(gainAcc),
          });
    const transferTx = target
      ? await record({
          kind: "transfer",
          toAccountId: target.id,
          amountMinor: proceedsAcc,
          ...(received !== undefined ? { toAmountMinor: received } : {}),
        })
      : null;
    return {
      holding,
      currency: h.currency,
      proceedsMinor: proceeds,
      costMinor: cost,
      gainMinor: cost === null ? null : proceeds - cost,
      resultTx,
      transferTx,
    };
  },
});
