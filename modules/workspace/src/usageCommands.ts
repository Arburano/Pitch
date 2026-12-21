import { defineCommand, type RunMeta } from "@study/commands";
import {
  getMeta,
  type LocalStore,
  listAppSessions,
  pruneAppSessions,
  setMeta,
  upsertAppSessions,
} from "@study/db";
import { z } from "zod";
import { timeZoneOf, type WorkspaceCtx } from "./context";
import { DATE_RE, isValidDate, localDateOf } from "./dates";
import { WorkspaceError } from "./errors";
import {
  APP_CATEGORIES,
  type AppCategory,
  type AppSession,
  type AppTotal,
  appTotals,
  type CategoryOverrides,
  categoryOf,
  clipSpan,
  countSwitches,
  dayRange,
  minutesOfMs,
  type Span,
  sessionsIn,
  spanMs,
  type UsageState,
  unionSpans,
  usageState,
} from "./usage";

/**
 * Команди `ws.usage.*` (W8j). Дані приватні: таблиця й налаштування живуть лише на цьому
 * пристрої (`ws_app_session`, `local_meta` — не `ws_setting`, яка синхронізується), агенту
 * команди заборонені політикою (`ws.usage.` у `DEFAULT_POLICY.deny`) і ще раз тут.
 */

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

const META_KEYS = {
  settings: "ws.usage.settings",
  categories: "ws.usage.categories",
  coverage: "ws.usage.coverage",
} as const;

export interface UsageSettings {
  /** «Показувати агенту використання застосунків»: лише назви й хвилини за день. */
  showToAgent: boolean;
  /** Скільки днів зберігати сеанси. */
  retentionDays: number;
}

const settingsSchema = z.object({
  showToAgent: z.boolean().default(false).catch(false),
  retentionDays: z.number().int().min(7).max(3650).default(90).catch(90),
});
const overridesSchema = z.record(z.string(), z.enum(APP_CATEGORIES).nullable().catch(null));
const coverageSchema = z.array(z.object({ startMs: z.number(), endMs: z.number() }));

async function readJson<T>(store: LocalStore, key: string, schema: z.ZodType<T>, empty: T) {
  const raw = await getMeta(store.db, key);
  if (raw === null) return empty;
  try {
    const p = schema.safeParse(JSON.parse(raw));
    return p.success ? p.data : empty;
  } catch {
    // Битий JSON — як відсутній: для приватності це найсуворіші значення.
    return empty;
  }
}

export const readUsageSettings = (store: LocalStore): Promise<UsageSettings> =>
  readJson(store, META_KEYS.settings, settingsSchema, settingsSchema.parse({}));

export async function readCategoryOverrides(
  store: LocalStore,
): Promise<Record<string, AppCategory>> {
  const raw = await readJson(store, META_KEYS.categories, overridesSchema, {});
  return Object.fromEntries(
    Object.entries(raw).filter((e): e is [string, AppCategory] => e[1] !== null),
  );
}

const readCoverage = (store: LocalStore): Promise<Span[]> =>
  readJson(store, META_KEYS.coverage, coverageSchema, []);

/** Агент — за контекстом або за викликом: достатньо одного з двох. */
export const isAgent = (ctx: WorkspaceCtx, meta?: RunMeta) =>
  ctx.caller === "agent" || meta?.caller === "agent";

function ownerOnly(ctx: WorkspaceCtx, meta?: RunMeta) {
  if (isAgent(ctx, meta)) {
    throw new WorkspaceError("forbidden", "App usage is not available to the agent");
  }
}

export interface DayUsageData {
  state: UsageState;
  /** Нормалізовані, обрізані межами дня. */
  sessions: AppSession[];
  overrides: CategoryOverrides;
}

/** Сеанси дня з бази. Не перевіряє, хто питає, — це робить команда. */
export async function readDayUsage(ctx: WorkspaceCtx, date: string): Promise<DayUsageData> {
  const range = dayRange(date, timeZoneOf(ctx));
  const nowMs = ctx.now().getTime();
  const sessions = sessionsIn(await listAppSessions(ctx.store, range.startMs, range.endMs), range);
  return {
    state: usageState(await readCoverage(ctx.store), range, nowMs, sessions.length > 0),
    sessions,
    overrides: await readCategoryOverrides(ctx.store),
  };
}

const sessionInput = z.object({
  pkg: z.string().trim().min(1).max(255),
  label: z.string().trim().max(200).default(""),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
});

export interface UsageImportResult {
  /** Додані або змінені рядки (повторний імпорт — 0). */
  saved: number;
  /** Биті, майбутні або старіші за термін зберігання. */
  skipped: number;
  /** Видалені за терміном зберігання. */
  pruned: number;
}

export const usageImport = defineCommand({
  id: "ws.usage.import",
  summary:
    "Save app sessions read from the system on this device (idempotent); drops ones past retention",
  input: z.object({
    sessions: z.array(sessionInput).max(20_000),
    fromMs: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe("range the plugin's answer covers, ms UTC"),
    toMs: z.number().int().nonnegative().optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<UsageImportResult> => {
    ownerOnly(ctx, meta);
    const nowMs = ctx.now().getTime();
    const { retentionDays } = await readUsageSettings(ctx.store);
    const keepFrom = nowMs - retentionDays * DAY_MS;
    // Хвилина запасу: годинник плагіна читається раніше чи пізніше за `ctx.now()`.
    const latest = nowMs + MIN_MS;
    const sessions = input.sessions.flatMap((s) => {
      const c = clipSpan(s, { startMs: 0, endMs: latest });
      return c && c.endMs >= keepFrom ? [{ ...c, label: c.label || c.pkg }] : [];
    });
    const saved = await upsertAppSessions(ctx.store, sessions);
    const pruned = await pruneAppSessions(ctx.store, keepFrom);
    if (input.fromMs !== undefined && input.toMs !== undefined) {
      const next = unionSpans([
        ...(await readCoverage(ctx.store)),
        { startMs: input.fromMs, endMs: Math.min(input.toMs, latest) },
      ]).flatMap((s) => clipSpan(s, { startMs: keepFrom, endMs: latest }) ?? []);
      await setMeta(ctx.store.db, META_KEYS.coverage, JSON.stringify(next));
    }
    return { saved, skipped: input.sessions.length - sessions.length, pruned };
  },
});

export interface UsageDay {
  date: string;
  timeZone: string;
  state: UsageState;
  minutes: number;
  /** Хвилини за категоріями. */
  byCategory: Record<AppCategory, number>;
  switches: number;
  apps: AppTotal[];
  sessions: (AppSession & { category: AppCategory })[];
}

const dateInput = z.string().regex(DATE_RE, "YYYY-MM-DD").refine(isValidDate, "no such date");

export const usageDay = defineCommand({
  id: "ws.usage.day",
  summary: "App usage on this device for a local day (default today): apps, categories, sessions",
  input: z.object({ date: dateInput.optional() }),
  mutates: false,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<UsageDay> => {
    ownerOnly(ctx, meta);
    const timeZone = timeZoneOf(ctx);
    const date = input.date ?? localDateOf(ctx.now().getTime(), timeZone);
    const { state, sessions, overrides } = await readDayUsage(ctx, date);
    const apps = appTotals(sessions, overrides);
    const sum = (c: AppCategory) =>
      minutesOfMs(apps.reduce((a, x) => a + (x.category === c ? x.ms : 0), 0));
    return {
      date,
      timeZone,
      state,
      minutes: minutesOfMs(sessions.reduce((a, s) => a + spanMs(s), 0)),
      byCategory: {
        work: sum("work"),
        neutral: sum("neutral"),
        distracting: sum("distracting"),
      },
      switches: countSwitches(sessions),
      apps,
      sessions: sessions.map((s) => ({ ...s, category: categoryOf(s.pkg, overrides) })),
    };
  },
});

export const usageCategorySet = defineCommand({
  id: "ws.usage.category.set",
  summary: "Set the category of an app on this device; null returns to the default",
  input: z.object({
    pkg: z.string().trim().min(1).max(255),
    category: z.enum(APP_CATEGORIES).nullable(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta) => {
    ownerOnly(ctx, meta);
    const { [input.pkg]: _old, ...rest } = await readCategoryOverrides(ctx.store);
    const next = input.category === null ? rest : { ...rest, [input.pkg]: input.category };
    await setMeta(ctx.store.db, META_KEYS.categories, JSON.stringify(next));
    return {
      pkg: input.pkg,
      category: categoryOf(input.pkg, next),
      custom: input.category !== null,
    };
  },
});

export interface UsageSettingsView extends UsageSettings {
  /** Категорії, які змінив власник. */
  categories: Record<string, AppCategory>;
  /** Кінець останнього імпортованого діапазону — звідки читати далі; null — ще не імпортували. */
  importedToMs: number | null;
}

async function settingsView(ctx: WorkspaceCtx): Promise<UsageSettingsView> {
  return {
    ...(await readUsageSettings(ctx.store)),
    categories: await readCategoryOverrides(ctx.store),
    importedToMs: (await readCoverage(ctx.store)).at(-1)?.endMs ?? null,
  };
}

export const usageSettingsGet = defineCommand({
  id: "ws.usage.settings.get",
  summary: "App usage settings of this device: agent access, retention, categories, last import",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: WorkspaceCtx, meta): Promise<UsageSettingsView> => {
    ownerOnly(ctx, meta);
    return settingsView(ctx);
  },
});

export const usageSettingsSet = defineCommand({
  id: "ws.usage.settings.set",
  summary: "Change app usage settings of this device (agent access is off by default)",
  input: z.object({
    showToAgent: z.boolean().optional(),
    retentionDays: z.number().int().min(7).max(3650).optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<UsageSettingsView> => {
    ownerOnly(ctx, meta);
    const prev = await readUsageSettings(ctx.store);
    const next: UsageSettings = {
      showToAgent: input.showToAgent ?? prev.showToAgent,
      retentionDays: input.retentionDays ?? prev.retentionDays,
    };
    await setMeta(ctx.store.db, META_KEYS.settings, JSON.stringify(next));
    return settingsView(ctx);
  },
});

export const usageCommands = [
  usageImport,
  usageDay,
  usageCategorySet,
  usageSettingsGet,
  usageSettingsSet,
];
