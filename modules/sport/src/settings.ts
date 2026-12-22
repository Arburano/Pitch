import { defineCommand } from "@study/commands";
import { z } from "zod";
import {
  defaultSettings,
  readSettings,
  SETTING_KEYS,
  type SettingKey,
  type SportCtx,
  writeSetting,
} from "./context";
import type { WeightUnit } from "./logic/units";

/** Налаштування, типові значення яких залежать від одиниць. */
const UNIT_DEPENDENT = ["barG", "plates", "incrementG"] as const;

export const settingsGet = defineCommand({
  id: "sport.settings.get",
  summary:
    "Show sport settings: units, e1RM formula, bar and plates, increment, weekly target sets, recovery threshold, rest, week start",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: SportCtx) => readSettings(ctx),
});

export const settingsSet = defineCommand({
  id: "sport.settings.set",
  summary: `Change one sport setting (${SETTING_KEYS.join(", ")}); loads are integer grams`,
  input: z.object({
    key: z.enum(SETTING_KEYS),
    value: z.unknown().describe("JSON value for the key"),
  }),
  mutates: true,
  run: async (input, ctx: SportCtx) => {
    const before = await readSettings(ctx);
    const units = await writeSetting(ctx, input.key, input.value);
    if (input.key === "units" && units !== before.units) {
      // Гриф, диски й крок, що лишились типовими для старих одиниць, стають типовими для нових.
      const oldDefaults = defaultSettings(before.units);
      const newDefaults = defaultSettings(units as WeightUnit);
      for (const key of UNIT_DEPENDENT) {
        if (JSON.stringify(before[key]) === JSON.stringify(oldDefaults[key])) {
          await writeSetting(ctx, key, newDefaults[key]);
        }
      }
    }
    return readSettings(ctx);
  },
});

export interface SportSetupResult {
  /** Ключі, записані цим викликом (уже задані не змінюються). */
  created: SettingKey[];
}

export const sportSetup = defineCommand({
  id: "sport.setup",
  summary:
    "Prepare sport: store default settings with deterministic ids (idempotent; units used only if not set)",
  input: z.object({ units: z.enum(["kg", "lb"]).default("kg") }),
  mutates: true,
  run: async (
    input,
    ctx: SportCtx,
  ): Promise<SportSetupResult & Awaited<ReturnType<typeof readSettings>>> => {
    const created: SettingKey[] = [];
    const seed = input.units === "kg";
    let current = await readSettings(ctx);
    if (!current.set.includes("units")) {
      // Вибрані фунти — рішення користувача, а не типове значення.
      await writeSetting(ctx, "units", input.units, { seed });
      created.push("units");
      current = await readSettings(ctx);
    }
    for (const key of SETTING_KEYS) {
      if (current.set.includes(key) || created.includes(key)) continue;
      await writeSetting(ctx, key, current[key as keyof typeof current], { seed });
      created.push(key);
    }
    return { created, ...(await readSettings(ctx)) };
  },
});
