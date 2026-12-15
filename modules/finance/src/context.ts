import { createRepository, type LocalStore, type Row, schema } from "@study/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { deviceTimeZone } from "./dates";
import { FinanceError } from "./errors";
import { FX_SOURCES, type FxSource, type MarketData } from "./market/types";
import { isCurrency } from "./money";
import { setupKeys, uuidv5 } from "./uuid";

/** Курс `from` → `to` на календарну дату (десятковий рядок) або null, якщо невідомий. */
export type RatesLookup = (from: string, to: string, date: string) => Promise<string | null>;

export interface FinanceCtx {
  store: LocalStore;
  now(): Date;
  rates?: RatesLookup;
  /**
   * Котирування й курси з кешем на день (`createMarketData`). Немає — позиції оцінюються за
   * собівартістю, команди `finance.market.*` відповідають `{ ok: false, error: "unsupported" }`.
   */
  market?: MarketData;
  /** IANA-пояс для `local_date`; типово — пояс пристрою. Тести передають явно. */
  timeZone?: string;
}

export type Account = Row<typeof schema.finAccount>;
export type Category = Row<typeof schema.finCategory>;
export type Tx = Row<typeof schema.finTx>;
export type Budget = Row<typeof schema.finBudget>;
export type Subscription = Row<typeof schema.finSubscription>;
export type Holding = Row<typeof schema.finHolding>;

export const repos = (ctx: FinanceCtx) => ({
  accounts: createRepository(ctx.store, schema.finAccount),
  categories: createRepository(ctx.store, schema.finCategory),
  txs: createRepository(ctx.store, schema.finTx),
  settings: createRepository(ctx.store, schema.finSetting),
  budgets: createRepository(ctx.store, schema.finBudget),
  subs: createRepository(ctx.store, schema.finSubscription),
  holdings: createRepository(ctx.store, schema.finHolding),
});

export const timeZoneOf = (ctx: FinanceCtx) => ctx.timeZone ?? deviceTimeZone();

export const currencySchema = z
  .string()
  .transform((s) => s.trim().toUpperCase())
  .refine(isCurrency, "unknown currency code");

/** `remind_days_before` підписки без нагадування (схема не змінюється — рішення 20 у PLAN.md). */
export const NO_REMINDER = -1;

/** Налаштування Finance: ключ → схема значення (у `fin_setting.value` — JSON). */
export const SETTINGS = {
  baseCurrency: currencySchema,
  locale: z.string().min(2).max(35),
  defaultAccountId: z.string().nullable(),
  /** F9: звідки брати курси (`ctx.rates` у додатку). */
  fxSource: z.enum(FX_SOURCES),
  /** F9: нагадування про підписки на цьому й інших пристроях (вимкнено — розклад порожній). */
  remindersEnabled: z.boolean(),
  /** F9: «Нагадати» для нової підписки; -1 — без нагадування. */
  remindDaysDefault: z.number().int().min(NO_REMINDER).max(30),
  /** F9: банер «Перевищено ліміт» при запуску. */
  budgetAlerts: z.boolean(),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export interface FinanceSettings {
  baseCurrency: string;
  locale: string;
  defaultAccountId: string | null;
  fxSource: FxSource;
  remindersEnabled: boolean;
  remindDaysDefault: number;
  budgetAlerts: boolean;
}

export const DEFAULT_SETTINGS: FinanceSettings = {
  baseCurrency: "UAH",
  locale: "uk-UA",
  defaultAccountId: null,
  fxSource: "nbu",
  remindersEnabled: true,
  remindDaysDefault: 1,
  budgetAlerts: true,
};

/** Найновіший (за rev) живий рядок кожного ключа — унікальність ключа на читанні (LWW). */
async function latestSettingRows(ctx: FinanceCtx) {
  const rows = await repos(ctx).settings.list();
  const byKey = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const cur = byKey.get(r.key);
    if (!cur || r.rev > cur.rev) byKey.set(r.key, r);
  }
  return byKey;
}

export async function readSettings(ctx: FinanceCtx): Promise<FinanceSettings & { set: string[] }> {
  const out: FinanceSettings = { ...DEFAULT_SETTINGS };
  const set: string[] = [];
  for (const [key, row] of await latestSettingRows(ctx)) {
    if (!(key in SETTINGS)) continue;
    try {
      const parsed = SETTINGS[key as SettingKey].safeParse(JSON.parse(row.value));
      if (parsed.success) {
        (out as unknown as Record<string, unknown>)[key] = parsed.data;
        set.push(key);
      }
    } catch {
      // Битий JSON з іншого пристрою — лишаємо типове значення.
    }
  }
  return { ...out, set: set.sort() };
}

export async function writeSetting(ctx: FinanceCtx, key: SettingKey, value: unknown) {
  const parsed = SETTINGS[key].safeParse(value);
  if (!parsed.success) {
    throw new FinanceError("invalid", `Bad value for ${key}: ${z.prettifyError(parsed.error)}`);
  }
  const json = JSON.stringify(parsed.data);
  const existing = (await latestSettingRows(ctx)).get(key);
  const { settings } = repos(ctx);
  if (existing) await settings.update(existing.id, { value: json });
  else {
    // Детермінований id: той самий ключ на двох пристроях — один рядок після синку (LWW).
    const id = await uuidv5(setupKeys.setting(key));
    const taken = await rowExists(ctx, "setting", id);
    await settings.insert({ ...(taken ? {} : { id }), key, value: json });
  }
  return parsed.data;
}

export async function requireAccount(ctx: FinanceCtx, id: string): Promise<Account> {
  const a = await repos(ctx).accounts.get(id);
  if (!a) throw new FinanceError("not_found", `Account ${id} not found`);
  return a;
}

export async function requireCategory(ctx: FinanceCtx, id: string): Promise<Category> {
  const c = await repos(ctx).categories.get(id);
  if (!c) throw new FinanceError("not_found", `Category ${id} not found`);
  return c;
}

const TABLES = {
  account: schema.finAccount,
  category: schema.finCategory,
  setting: schema.finSetting,
  tx: schema.finTx,
  subscription: schema.finSubscription,
  holding: schema.finHolding,
} as const;

/** Чи є рядок із цим id, разом із м'яко видаленими (репозиторій їх приховує). */
export async function rowExists(
  ctx: FinanceCtx,
  table: keyof typeof TABLES,
  id: string,
): Promise<boolean> {
  const t = TABLES[table] as typeof schema.finSetting;
  const row = await ctx.store.db.select({ id: t.id }).from(t).where(eq(t.id, id)).get();
  return row !== undefined;
}
