import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { todayOf } from "./analytics";
import {
  type Account,
  type Category,
  currencySchema,
  type FinanceCtx,
  NO_REMINDER,
  readSettings,
  repos,
  requireAccount,
  requireCategory,
  rowExists,
  type Subscription,
  type Tx,
} from "./context";
import {
  addDays,
  addMonthsClamped,
  DATE_RE,
  dayOf,
  daysBetween,
  daysInMonth,
  deviceTimeZone,
  MONTH_RE,
  zonedToUtc,
} from "./dates";
import { FinanceError } from "./errors";
import {
  convertMinor,
  divRoundHalfEven,
  exponentOf,
  isRate,
  minorToDecimal,
  parseAmount,
} from "./money";
import { insertSubscriptionExpense } from "./tx";
import { uuidv5 } from "./uuid";

const { finTx } = schema;

export const SUB_PERIODS = ["week", "month", "quarter", "year"] as const;
export type SubPeriod = (typeof SUB_PERIODS)[number];

const MONTHS_IN: Record<Exclude<SubPeriod, "week">, number> = { month: 1, quarter: 3, year: 12 };

/**
 * k-те списання від `base` (k ≥ 0). Тиждень — 7·every днів; місяць/квартал/рік — 1/3/12·every
 * місяців від дня `base` з притисканням до кінця місяця (31 → 30/29/28). Кожне k рахується
 * від `base`, тож у межах проєкції день не «з'їжджає» (31 січ → 28 лют → 31 бер).
 */
export function occurrence(base: string, period: SubPeriod, every: number, k: number): string {
  if (period === "week") return addDays(base, 7 * every * k);
  return addMonthsClamped(base, MONTHS_IN[period] * every * k);
}

/** Наступне списання після `date` (на ньому ж день із `date` — якорем стає він). */
export const nextChargeAfter = (date: string, period: SubPeriod, every: number) =>
  occurrence(date, period, every, 1);

/** Списання з `base` уперед, що потрапляють у [from, to] (YYYY-MM-DD, включно). */
export function occurrencesBetween(
  base: string,
  period: SubPeriod,
  every: number,
  from: string,
  to: string,
): string[] {
  const out: string[] = [];
  // Стеля на випадок дуже старої дати й тижневого періоду (≈ 19 років).
  for (let k = 0; k < 1000; k++) {
    const d = occurrence(base, period, every, k);
    if (d > to) break;
    if (d >= from) out.push(d);
  }
  return out;
}

/**
 * Частка одного списання на місяць і на рік як дріб num/den. Рік = 12 місяців = 52 тижні,
 * тож тижнева підписка коштує 52/12 списання на місяць.
 */
export function periodShare(
  period: SubPeriod,
  every: number,
): { month: [bigint, bigint]; year: [bigint, bigint] } {
  const e = BigInt(every);
  switch (period) {
    case "week":
      return { month: [52n, 12n * e], year: [52n, e] };
    case "month":
      return { month: [1n, e], year: [12n, e] };
    case "quarter":
      return { month: [1n, 3n * e], year: [4n, e] };
    case "year":
      return { month: [1n, 12n * e], year: [1n, e] };
  }
}

/**
 * amount (`from`) × rate × num/den → мінімальні одиниці `to` одним діленням на BigInt
 * з банківським округленням (курс і нормалізація періоду не округлюються окремо).
 */
export function scaleMinor(
  amountMinor: number,
  from: string,
  to: string,
  rate: string,
  [num, den]: [bigint, bigint],
): number {
  if (!isRate(rate)) throw new FinanceError("invalid", `Bad exchange rate "${rate}"`);
  const [i = "0", f = ""] = rate.split(".");
  const n = BigInt(amountMinor) * BigInt(i + f) * 10n ** BigInt(exponentOf(to)) * num;
  const d = 10n ** BigInt(exponentOf(from) + f.length) * den;
  const v = divRoundHalfEven(n, d);
  if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new FinanceError("invalid", "Amount is too large");
  return Number(v);
}

/**
 * Курс `from` → `to` на дату: «1» для однакових, `ctx.rates`, а для базової валюти —
 * останній знімок `fx_rate` в операціях цієї валюти (як «Підсумок» аналітики). Інакше null.
 */
export async function rateFor(
  ctx: FinanceCtx,
  from: string,
  to: string,
  date: string,
  base: string,
): Promise<string | null> {
  if (from === to) return "1";
  const r = ctx.rates ? await ctx.rates(from, to, date) : null;
  if (r && isRate(r)) return r;
  if (to !== base) return null;
  const row = await ctx.store.db
    .select({ fx: finTx.fxRate })
    .from(finTx)
    .where(and(eq(finTx.isDeleted, false), eq(finTx.currency, from)))
    .orderBy(desc(finTx.occurredAt))
    .get();
  return row?.fx && isRate(row.fx) ? row.fx : null;
}

/** Чи має підписка нагадування (`remind_days_before` = -1 — «без нагадування»). */
export const hasReminder = (sub: Pick<Subscription, "remindDaysBefore">) =>
  sub.remindDaysBefore >= 0;

/**
 * Мить нагадування: 09:00 місцевого часу за `remindDaysBefore` днів до списання;
 * null — без нагадування (`NO_REMINDER`).
 */
export function reminderAt(
  sub: Pick<Subscription, "nextChargeOn" | "remindDaysBefore">,
  timeZone: string,
): number | null {
  if (!hasReminder(sub)) return null;
  const day = addDays(sub.nextChargeOn, -sub.remindDaysBefore);
  const [y, mo, d] = day.split("-").map(Number) as [number, number, number];
  return zonedToUtc({ y, mo, d, h: 9 }, timeZone);
}

/** Стабільний ключ списання (sub, дата) → UUIDv5 id операції: два пристрої не спишуть двічі. */
export const chargeKey = (subId: string, date: string) => `fin:sub:${subId}:${date}`;

const dateInput = z
  .string()
  .regex(DATE_RE, "YYYY-MM-DD")
  .refine((s) => Number(s.slice(8)) <= daysInMonth(s.slice(0, 7)), "no such day");

const amountInput = z.union([z.string(), z.number()]);

const subFields = {
  amount: amountInput.optional().describe("in the subscription currency, e.g. '9,99'"),
  amountMinor: z.number().int().optional().describe("same as amount, in minor units"),
  currency: currencySchema.optional().describe("defaults to the account currency"),
  accountId: z.string().optional().describe("account it is charged from; defaults to default"),
  period: z.enum(SUB_PERIODS).optional().describe("default month"),
  every: z.number().int().min(1).max(120).optional().describe("every N periods, default 1"),
  nextChargeOn: dateInput.optional().describe("next charge date (local), default today"),
  remindDaysBefore: z
    .number()
    .int()
    .min(NO_REMINDER)
    .max(30)
    .optional()
    .describe("days before the charge; default from settings (1); 0 = that day; -1 = no reminder"),
  active: z.boolean().optional(),
};

function amountOf(raw: string | number | undefined, minor: number | undefined, currency: string) {
  const v =
    minor ??
    (raw === undefined
      ? undefined
      : parseAmount(typeof raw === "number" ? String(raw) : raw, currency));
  if (v !== undefined && v <= 0) throw new FinanceError("invalid", "Amount must be positive");
  return v;
}

async function checkAccount(ctx: FinanceCtx, id: string, prev?: Subscription): Promise<Account> {
  const a = await requireAccount(ctx, id);
  if (a.archived && prev?.accountId !== id) {
    throw new FinanceError("invalid", `Account ${a.name} is archived`);
  }
  return a;
}

async function checkCategory(ctx: FinanceCtx, id: string, prev?: Subscription) {
  const c = await requireCategory(ctx, id);
  if (c.kind !== "expense")
    throw new FinanceError("invalid", `${c.name} is not an expense category`);
  if (c.archived && prev?.categoryId !== id) {
    throw new FinanceError("invalid", `Category ${c.name} is archived`);
  }
}

async function requireSub(ctx: FinanceCtx, id: string): Promise<Subscription> {
  const s = await repos(ctx).subs.get(id);
  if (!s) throw new FinanceError("not_found", `Subscription ${id} not found`);
  return s;
}

export const subAdd = defineCommand({
  id: "finance.sub.add",
  summary: "Add a recurring payment (subscription)",
  input: z.object({
    title: z.string().trim().min(1).max(120),
    ...subFields,
    categoryId: z.string().optional().describe("expense category"),
    note: z.string().max(2000).optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Subscription> => {
    const settings = await readSettings(ctx);
    const accountId = input.accountId ?? settings.defaultAccountId;
    if (!accountId) throw new FinanceError("invalid", "accountId is required");
    const account = await checkAccount(ctx, accountId);
    if (input.categoryId) await checkCategory(ctx, input.categoryId);
    const currency = input.currency ?? account.currency;
    const amountMinor = amountOf(input.amount, input.amountMinor, currency);
    if (amountMinor === undefined) throw new FinanceError("invalid", "amount is required");
    return repos(ctx).subs.insert({
      title: input.title,
      amountMinor,
      currency,
      accountId,
      categoryId: input.categoryId ?? null,
      period: input.period ?? "month",
      every: input.every ?? 1,
      nextChargeOn: input.nextChargeOn ?? todayOf(ctx),
      remindDaysBefore: input.remindDaysBefore ?? settings.remindDaysDefault,
      active: input.active ?? true,
      note: input.note?.trim() || null,
    });
  },
});

export const subUpdate = defineCommand({
  id: "finance.sub.update",
  summary: "Edit a subscription (amount, account, period, next date, reminder)",
  input: z.object({
    id: z.string(),
    title: z.string().trim().min(1).max(120).optional(),
    ...subFields,
    categoryId: z.string().nullable().optional(),
    note: z.string().max(2000).nullable().optional(),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Subscription> => {
    const prev = await requireSub(ctx, input.id);
    const accountId = input.accountId ?? prev.accountId;
    await checkAccount(ctx, accountId, prev);
    if (input.categoryId) await checkCategory(ctx, input.categoryId, prev);
    const currency = input.currency ?? prev.currency;
    const given = input.amount !== undefined || input.amountMinor !== undefined;
    if (currency !== prev.currency && !given) {
      throw new FinanceError("invalid", `Give the amount in ${currency}`);
    }
    const amountMinor = given
      ? (amountOf(input.amount, input.amountMinor, currency) as number)
      : prev.amountMinor;
    const patch = {
      title: input.title ?? prev.title,
      amountMinor,
      currency,
      accountId,
      categoryId: input.categoryId !== undefined ? input.categoryId : prev.categoryId,
      period: input.period ?? prev.period,
      every: input.every ?? prev.every,
      nextChargeOn: input.nextChargeOn ?? prev.nextChargeOn,
      remindDaysBefore: input.remindDaysBefore ?? prev.remindDaysBefore,
      active: input.active ?? prev.active,
      note: input.note !== undefined ? input.note?.trim() || null : prev.note,
    };
    return (await repos(ctx).subs.update(prev.id, patch)) as Subscription;
  },
});

const bySchedule = (a: Subscription, b: Subscription) =>
  Number(b.active) - Number(a.active) ||
  a.nextChargeOn.localeCompare(b.nextChargeOn) ||
  a.title.localeCompare(b.title);

export const subList = defineCommand({
  id: "finance.sub.list",
  summary: "List subscriptions: active by next charge date, then paused",
  input: z.object({ active: z.boolean().optional().describe("only active (true) or paused") }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<Subscription[]> => {
    const rows = await repos(ctx).subs.list();
    return rows
      .filter((s) => input.active === undefined || s.active === input.active)
      .sort(bySchedule);
  },
});

export const subGet = defineCommand({
  id: "finance.sub.get",
  summary: "Show one subscription",
  input: z.object({ id: z.string() }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<Subscription> => requireSub(ctx, input.id),
});

export const subPause = defineCommand({
  id: "finance.sub.pause",
  summary: "Pause a subscription: no charges or reminders until resumed",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Subscription> => {
    await requireSub(ctx, input.id);
    return (await repos(ctx).subs.update(input.id, { active: false })) as Subscription;
  },
});

export const subResume = defineCommand({
  id: "finance.sub.resume",
  summary: "Resume a subscription; missed dates while paused are skipped, not charged",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<Subscription> => {
    const prev = await requireSub(ctx, input.id);
    const today = todayOf(ctx);
    // Пропущені за паузи дати не списуються: перше списання не раніше сьогодні, від того ж якоря.
    let next = prev.nextChargeOn;
    for (let k = 1; next < today && k < 10_000; k++) {
      next = occurrence(prev.nextChargeOn, prev.period, prev.every, k);
    }
    return (await repos(ctx).subs.update(input.id, {
      active: true,
      nextChargeOn: next,
    })) as Subscription;
  },
});

export const subDelete = defineCommand({
  id: "finance.sub.delete",
  summary: "Delete a subscription (soft delete); its past charges stay in operations",
  input: z.object({ id: z.string() }),
  mutates: true,
  run: async (input, ctx: FinanceCtx) => {
    await requireSub(ctx, input.id);
    await repos(ctx).subs.remove(input.id);
    return { id: input.id, deleted: true };
  },
});

// ── Списання ─────────────────────────────────────────────────────────────

export interface ChargeResult {
  subscriptionId: string;
  /** Дата списання (колишня `next_charge_on`). */
  date: string;
  /** false — операцію з цим id уже створено (на цьому чи іншому пристрої). */
  created: boolean;
  /** Операція списання; null — її вже видалили. */
  tx: Tx | null;
  nextChargeOn: string;
}

interface ChargeOptions {
  amountMinor?: number;
  fxRate?: string;
}

/**
 * Списати `sub` на дату `next_charge_on`: витрата з id = UUIDv5(`fin:sub:<id>:<дата>`) і
 * `subscription_id`, потім `next_charge_on` → наступна дата. Якщо рядок із цим id уже є
 * (навіть видалений) — нова операція не створюється, дата лише зсувається.
 */
async function chargeSub(
  ctx: FinanceCtx,
  sub: Subscription,
  base: string,
  opts: ChargeOptions = {},
): Promise<ChargeResult> {
  const date = sub.nextChargeOn;
  const id = await uuidv5(chargeKey(sub.id, date));
  let tx: Tx | null = null;
  let created = false;
  if (await rowExists(ctx, "tx", id)) {
    tx = (await repos(ctx).txs.get(id)) ?? null;
  } else {
    const account = await requireAccount(ctx, sub.accountId);
    let amountMinor = opts.amountMinor;
    if (amountMinor === undefined) {
      const rate = await rateFor(ctx, sub.currency, account.currency, date, base);
      if (!rate) {
        throw new FinanceError(
          "invalid",
          `No ${sub.currency}→${account.currency} rate for ${date}: pass the charged amount`,
        );
      }
      amountMinor = convertMinor(sub.amountMinor, sub.currency, account.currency, rate);
    }
    if (amountMinor <= 0) throw new FinanceError("invalid", "Amount must be positive");
    const fxRate =
      opts.fxRate ??
      (account.currency === base
        ? undefined
        : ((await rateFor(ctx, account.currency, base, date, base)) ?? undefined));
    let categoryId: string | null = null;
    if (sub.categoryId) {
      const c: Category | undefined = await repos(ctx).categories.get(sub.categoryId);
      // Видалена/архівна категорія не блокує списання — операція буде без категорії.
      if (c && !c.archived && c.kind === "expense") categoryId = c.id;
    }
    tx = await insertSubscriptionExpense(ctx, {
      id,
      subscriptionId: sub.id,
      accountId: account.id,
      amountMinor,
      categoryId,
      title: sub.title,
      note:
        sub.currency === account.currency
          ? null
          : `${minorToDecimal(sub.amountMinor, sub.currency)} ${sub.currency}`,
      localDate: date,
      ...(fxRate ? { fxRate } : {}),
    });
    created = true;
  }
  const nextChargeOn = nextChargeAfter(date, sub.period, sub.every);
  await repos(ctx).subs.update(sub.id, { nextChargeOn });
  return { subscriptionId: sub.id, date, created, tx, nextChargeOn };
}

export const subCharge = defineCommand({
  id: "finance.sub.charge",
  summary: "Record the next charge of a subscription as an expense and move the next date",
  input: z.object({
    id: z.string(),
    amount: amountInput.optional().describe("actually charged, in the account currency"),
    amountMinor: z.number().int().optional(),
    fxRate: z
      .string()
      .refine(isRate, "decimal rate > 0")
      .optional()
      .describe("base currency per 1 unit of the account currency"),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<ChargeResult> => {
    const sub = await requireSub(ctx, input.id);
    if (!sub.active) throw new FinanceError("conflict", `${sub.title} is paused`);
    const { baseCurrency } = await readSettings(ctx);
    const account = await requireAccount(ctx, sub.accountId);
    const amountMinor =
      input.amountMinor ??
      (input.amount === undefined
        ? undefined
        : parseAmount(String(input.amount), account.currency));
    return chargeSub(ctx, sub, baseCurrency, {
      ...(amountMinor !== undefined ? { amountMinor } : {}),
      ...(input.fxRate ? { fxRate: input.fxRate } : {}),
    });
  },
});

export interface SettleFailure {
  subscriptionId: string;
  title: string;
  date: string;
  message: string;
}

export interface SettleResult {
  today: string;
  charged: ChargeResult[];
  failed: SettleFailure[];
}

/** Скільки пропущених списань однієї підписки наздоганяти за раз. */
const MAX_CATCH_UP = 400;

export const subSettle = defineCommand({
  id: "finance.sub.settle",
  summary: "Catch up: charge every active subscription whose charge date has passed",
  input: z.object({
    includeToday: z
      .boolean()
      .default(false)
      .describe("also charge today's dates (by default they stay 'due today')"),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<SettleResult> => {
    const today = todayOf(ctx);
    const through = input.includeToday ? today : addDays(today, -1);
    const { baseCurrency } = await readSettings(ctx);
    const charged: ChargeResult[] = [];
    const failed: SettleFailure[] = [];
    const due = (await repos(ctx).subs.list()).filter((s) => s.active && s.nextChargeOn <= through);
    for (const first of due.sort(bySchedule)) {
      let sub = first;
      for (let i = 0; i < MAX_CATCH_UP && sub.nextChargeOn <= through; i++) {
        try {
          charged.push(await chargeSub(ctx, sub, baseCurrency));
        } catch (e) {
          if (!(e instanceof FinanceError)) throw e;
          failed.push({
            subscriptionId: sub.id,
            title: sub.title,
            date: sub.nextChargeOn,
            message: e.message,
          });
          break;
        }
        sub = await requireSub(ctx, sub.id);
      }
    }
    return { today, charged, failed };
  },
});

// ── Місяць і найближчі ───────────────────────────────────────────────────

export type SubBadge = "today" | "tomorrow" | "date" | "overdue" | "paused";

export interface SubRow extends Subscription {
  accountName: string | null;
  category: { name: string; icon: string | null; colorSlot: number } | null;
  /** Одне списання в базовій валюті за курсом на сьогодні; null — курсу немає. */
  baseAmountMinor: number | null;
  /** Еквівалент на місяць у базовій валюті (одне округлення); null — курсу немає. */
  monthlyBaseMinor: number | null;
  /** Дні цього місяця зі списаннями: уже записані операції + прогноз активної підписки. */
  dates: string[];
  /** З них — уже списані (є операція). */
  charged: string[];
  badge: SubBadge;
}

export interface SubDay {
  date: string;
  count: number;
  /** Сума відомих списань дня в базовій валюті. */
  baseAmountMinor: number;
}

export interface SubMonth {
  month: string;
  today: string;
  baseCurrency: string;
  /** Сума місячних еквівалентів активних підписок (базова валюта). */
  monthlyMinor: number;
  /** Сума річних еквівалентів активних підписок (кожна округлена один раз). */
  yearlyMinor: number;
  /** Активних підписок. */
  count: number;
  /** Активних без курсу до базової — не входять у суми. */
  unconverted: number;
  days: SubDay[];
  rows: SubRow[];
}

function badgeOf(sub: Subscription, today: string): SubBadge {
  if (!sub.active) return "paused";
  if (sub.nextChargeOn < today) return "overdue";
  if (sub.nextChargeOn === today) return "today";
  if (sub.nextChargeOn === addDays(today, 1)) return "tomorrow";
  return "date";
}

interface Priced {
  rate: string | null;
  baseAmountMinor: number | null;
  monthlyBaseMinor: number | null;
  yearlyBaseMinor: number | null;
}

async function price(
  ctx: FinanceCtx,
  sub: Subscription,
  base: string,
  today: string,
  cache: Map<string, string | null>,
): Promise<Priced> {
  if (!cache.has(sub.currency)) {
    cache.set(sub.currency, await rateFor(ctx, sub.currency, base, today, base));
  }
  const rate = cache.get(sub.currency) ?? null;
  if (!rate) return { rate, baseAmountMinor: null, monthlyBaseMinor: null, yearlyBaseMinor: null };
  const share = periodShare(sub.period, sub.every);
  return {
    rate,
    baseAmountMinor: scaleMinor(sub.amountMinor, sub.currency, base, rate, [1n, 1n]),
    monthlyBaseMinor: scaleMinor(sub.amountMinor, sub.currency, base, rate, share.month),
    yearlyBaseMinor: scaleMinor(sub.amountMinor, sub.currency, base, rate, share.year),
  };
}

export const subMonth = defineCommand({
  id: "finance.sub.month",
  summary: "Subscriptions for a month: monthly/yearly totals, calendar days with charges, rows",
  input: z.object({
    month: z.string().regex(MONTH_RE, "YYYY-MM").optional().describe("defaults to this month"),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<SubMonth> => {
    const today = todayOf(ctx);
    const month = input.month ?? today.slice(0, 7);
    const from = dayOf(month, 1);
    const to = dayOf(month, daysInMonth(month));
    const { baseCurrency } = await readSettings(ctx);
    const r = repos(ctx);
    const subs = (await r.subs.list()).sort(bySchedule);
    const accounts = new Map((await r.accounts.list()).map((a) => [a.id, a]));
    const cats = new Map((await r.categories.list()).map((c) => [c.id, c]));
    const ids = subs.map((s) => s.id);
    const txs = ids.length
      ? ((await ctx.store.db
          .select()
          .from(finTx)
          .where(
            and(
              eq(finTx.isDeleted, false),
              inArray(finTx.subscriptionId, ids),
              gte(finTx.localDate, from),
              lte(finTx.localDate, to),
            ),
          )
          .all()) as Tx[])
      : [];
    const days = new Map<string, SubDay>();
    const addDay = (date: string, minor: number | null) => {
      const d = days.get(date) ?? { date, count: 0, baseAmountMinor: 0 };
      d.count += 1;
      d.baseAmountMinor += minor ?? 0;
      days.set(date, d);
    };
    const rates = new Map<string, string | null>();
    let monthlyMinor = 0;
    let yearlyMinor = 0;
    let count = 0;
    let unconverted = 0;
    const rows: SubRow[] = [];
    for (const sub of subs) {
      const p = await price(ctx, sub, baseCurrency, today, rates);
      if (sub.active) {
        count += 1;
        if (p.monthlyBaseMinor === null || p.yearlyBaseMinor === null) unconverted += 1;
        else {
          monthlyMinor += p.monthlyBaseMinor;
          yearlyMinor += p.yearlyBaseMinor;
        }
      }
      const mine = txs.filter((t) => t.subscriptionId === sub.id);
      const charged = [...new Set(mine.map((t) => t.localDate))].sort();
      for (const t of mine) addDay(t.localDate, t.baseAmountMinor);
      const projected = sub.active
        ? occurrencesBetween(sub.nextChargeOn, sub.period, sub.every, from, to).filter(
            (d) => !charged.includes(d),
          )
        : [];
      for (const d of projected) addDay(d, p.baseAmountMinor);
      const cat = sub.categoryId ? cats.get(sub.categoryId) : undefined;
      rows.push({
        ...sub,
        accountName: accounts.get(sub.accountId)?.name ?? null,
        category: cat ? { name: cat.name, icon: cat.icon, colorSlot: cat.colorSlot } : null,
        baseAmountMinor: p.baseAmountMinor,
        monthlyBaseMinor: p.monthlyBaseMinor,
        dates: [...charged, ...projected].sort(),
        charged,
        badge: badgeOf(sub, today),
      });
    }
    return {
      month,
      today,
      baseCurrency,
      monthlyMinor,
      yearlyMinor,
      count,
      unconverted,
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
      rows,
    };
  },
});

export interface SubDueItem {
  subscriptionId: string;
  title: string;
  /** Дата списання. */
  date: string;
  /** Днів до списання (від'ємне — прострочено, ще не записано). */
  daysLeft: number;
  /** День нагадування (дата − remind_days_before). */
  remindOn: string;
  amountMinor: number;
  currency: string;
  baseAmountMinor: number | null;
  accountId: string;
}

export interface SubDue {
  today: string;
  baseCurrency: string;
  /** Активні зі списанням до сьогодні + `days` включно (і прострочені). */
  charges: SubDueItem[];
  /** Активні, чий день нагадування настав, а списання ще попереду або сьогодні. */
  reminders: SubDueItem[];
}

export const subDue = defineCommand({
  id: "finance.sub.due",
  summary: "Upcoming subscription charges within N days and reminders due today",
  input: z.object({ days: z.number().int().min(0).max(366).default(1) }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<SubDue> => {
    const today = todayOf(ctx);
    const { baseCurrency, remindersEnabled } = await readSettings(ctx);
    const until = addDays(today, input.days);
    const rates = new Map<string, string | null>();
    const charges: SubDueItem[] = [];
    const reminders: SubDueItem[] = [];
    const subs = (await repos(ctx).subs.list()).filter((s) => s.active).sort(bySchedule);
    for (const sub of subs) {
      const remindOn = addDays(sub.nextChargeOn, -Math.max(0, sub.remindDaysBefore));
      const isCharge = sub.nextChargeOn <= until;
      const isReminder =
        remindersEnabled && hasReminder(sub) && remindOn <= today && sub.nextChargeOn >= today;
      if (!isCharge && !isReminder) continue;
      const p = await price(ctx, sub, baseCurrency, today, rates);
      const item: SubDueItem = {
        subscriptionId: sub.id,
        title: sub.title,
        date: sub.nextChargeOn,
        daysLeft: daysBetween(today, sub.nextChargeOn),
        remindOn,
        amountMinor: sub.amountMinor,
        currency: sub.currency,
        baseAmountMinor: p.baseAmountMinor,
        accountId: sub.accountId,
      };
      if (isCharge) charges.push(item);
      if (isReminder) reminders.push(item);
    }
    return { today, baseCurrency, charges, reminders };
  },
});

/** Для адаптера сповіщень: розклад нагадувань активних підписок (мить у мс UTC). */
export function reminderSchedule(subs: Subscription[], timeZone = deviceTimeZone()) {
  return subs
    .filter((s) => s.active)
    .flatMap((s) => {
      const at = reminderAt(s, timeZone);
      return at === null ? [] : [{ sub: s, at }];
    })
    .sort((a, b) => a.at - b.at);
}
