import { defineCommand } from "@study/commands";
import { z } from "zod";
import {
  currencySchema,
  type FinanceCtx,
  readSettings,
  repos,
  rowExists,
  writeSetting,
} from "./context";
import { setupKeys, uuidv5 } from "./uuid";

export interface DefaultCategory {
  name: string;
  kind: "expense" | "income";
  icon: string;
  colorSlot: number;
}

const expense = (name: string, icon: string, colorSlot: number): DefaultCategory => ({
  name,
  kind: "expense",
  icon,
  colorSlot,
});
const income = (name: string, icon: string, colorSlot: number): DefaultCategory => ({
  name,
  kind: "income",
  icon,
  colorSlot,
});

/** Типові категорії (назви — українською, це дані користувача, а не рядки UI). */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  expense("Житло", "home", 1),
  expense("Продукти", "shopping-cart", 2),
  expense("Кафе", "coffee", 3),
  expense("Транспорт", "bus", 4),
  expense("Розваги", "gamepad", 5),
  expense("Здоров'я", "heart-pulse", 6),
  expense("Покупки", "shopping-bag", 7),
  expense("Подорожі", "plane", 8),
  expense("Підписки", "repeat", 1),
  expense("Інше", "dots", 2),
  income("Зарплата", "briefcase", 1),
  income("Фріланс", "laptop", 2),
  income("Кешбек", "percent", 3),
  income("Подарунки", "gift", 4),
  income("Інше", "dots", 5),
];

export interface SetupResult {
  baseCurrency: string;
  createdCategories: number;
  createdAccountId: string | null;
  defaultAccountId: string | null;
}

export const financeSetup = defineCommand({
  id: "finance.setup",
  summary: "Prepare finance: base currency, default categories and a default account (idempotent)",
  input: z.object({
    baseCurrency: currencySchema.default("UAH").describe("used only if not set yet"),
    accountName: z.string().trim().min(1).max(80).default("Картка"),
  }),
  mutates: true,
  run: async (input, ctx: FinanceCtx): Promise<SetupResult> => {
    let settings = await readSettings(ctx);
    if (!settings.set.includes("baseCurrency")) {
      await writeSetting(ctx, "baseCurrency", input.baseCurrency);
    }
    const { categories, accounts } = repos(ctx);
    const existing = await categories.list();
    const has = (c: DefaultCategory) =>
      existing.some((e) => e.kind === c.kind && e.name === c.name);
    let createdCategories = 0;
    for (const c of DEFAULT_CATEGORIES) {
      // Детермінований id (UUIDv5): та сама категорія з іншого пристрою зіллється LWW.
      // Рядок із цим id, навіть м'яко видалений, не створюємо знову; `has` — для старих даних.
      const id = await uuidv5(setupKeys.category(c.kind, c.name));
      if (has(c) || (await rowExists(ctx, "category", id))) continue;
      const sort = DEFAULT_CATEGORIES.filter((d) => d.kind === c.kind).indexOf(c);
      await categories.insert({ id, ...c, sort });
      createdCategories++;
    }

    settings = await readSettings(ctx);
    let createdAccountId: string | null = null;
    const all = await accounts.list();
    const accountId = await uuidv5(setupKeys.account());
    if (all.length === 0 && !(await rowExists(ctx, "account", accountId))) {
      const acc = await accounts.insert({
        id: accountId,
        name: input.accountName,
        kind: "card",
        currency: settings.baseCurrency,
        icon: "credit-card",
      });
      createdAccountId = acc.id;
    }
    const defaultOk =
      settings.defaultAccountId && all.some((a) => a.id === settings.defaultAccountId);
    if (!defaultOk) {
      const pick =
        createdAccountId ??
        all.filter((a) => !a.archived).sort((a, b) => a.sort - b.sort)[0]?.id ??
        null;
      if (pick) await writeSetting(ctx, "defaultAccountId", pick);
    }
    settings = await readSettings(ctx);
    return {
      baseCurrency: settings.baseCurrency,
      createdCategories,
      createdAccountId,
      defaultAccountId: settings.defaultAccountId,
    };
  },
});
