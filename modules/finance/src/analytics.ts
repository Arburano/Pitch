import { defineCommand } from "@study/commands";
import { schema } from "@study/db";
import { and, desc, eq, gte, lte, min, sql } from "drizzle-orm";
import { z } from "zod";
import { accountsWithBalances } from "./catalog";
import { type Category, type FinanceCtx, readSettings, repos, timeZoneOf } from "./context";
import {
  addMonths,
  DATE_RE,
  dayOf,
  daysInMonth,
  localDateOf,
  MONTH_RE,
  monthRange,
  weekdayOf,
} from "./dates";
import { FinanceError } from "./errors";
import { convertMinor, divRoundHalfEven, isRate } from "./money";
import { type Change, changeBetween } from "./summary";

const { finTx } = schema;

/** Категорія в аналітиці; `categoryId: null` — операції без категорії (або з видаленою). */
export interface CategoryRef {
  categoryId: string | null;
  name: string | null;
  colorSlot: number | null;
  icon: string | null;
}

export interface CategoryIndex {
  ref(id: string | null): CategoryRef;
  /** Категорія верхнього рівня (підкатегорії згортаються в батька); невідома — null. */
  top(id: string | null): string | null;
  get(id: string): Category | undefined;
}

/** Індекс категорій (разом з архівованими): назви, кольори, згортання підкатегорій у батька. */
export async function categoryIndex(ctx: FinanceCtx): Promise<CategoryIndex> {
  const all = await repos(ctx).categories.list();
  const byId = new Map(all.map((c) => [c.id, c]));
  const top = (id: string | null): string | null => {
    let cur = id ? byId.get(id) : undefined;
    if (!cur) return null;
    // Захист від циклів у батьках (дані з синхронізації).
    for (let i = 0; i < 16 && cur.parentId; i++) {
      const parent = byId.get(cur.parentId);
      if (!parent) break;
      cur = parent;
    }
    return cur.id;
  };
  const ref = (id: string | null): CategoryRef => {
    const c = id ? byId.get(id) : undefined;
    return c
      ? { categoryId: c.id, name: c.name, colorSlot: c.colorSlot, icon: c.icon }
      : { categoryId: null, name: null, colorSlot: null, icon: null };
  };
  return { ref, top, get: (id) => byId.get(id) };
}

/** Частка в базисних пунктах (10000 = 100%), BigInt з банківським округленням. */
export function shareBp(part: number, total: number): number {
  if (total <= 0) return 0;
  return Number(divRoundHalfEven(BigInt(part) * 10000n, BigInt(total)));
}

export type FlowKind = "expense" | "income";

export interface Bucket {
  /** YYYY-MM або YYYY-MM-DD. */
  bucket: string;
  categoryId: string | null;
  sumMinor: number;
  count: number;
}

/**
 * Суми операцій `kind` у базовій валюті за місяцями чи днями й категоріями (сирими, без згортання).
 * Перекази й м'яко видалені рядки не входять.
 */
export async function bucketTotals(
  ctx: FinanceCtx,
  kind: FlowKind,
  from: string,
  to: string,
  by: "month" | "day",
): Promise<Bucket[]> {
  const bucket =
    by === "month"
      ? sql<string>`substr(${finTx.localDate}, 1, 7)`
      : sql<string>`${finTx.localDate}`;
  const rows = await ctx.store.db
    .select({
      bucket,
      categoryId: finTx.categoryId,
      sum: sql<number>`coalesce(sum(${finTx.baseAmountMinor}), 0)`,
      n: sql<number>`count(*)`,
    })
    .from(finTx)
    .where(
      and(
        eq(finTx.isDeleted, false),
        eq(finTx.kind, kind),
        gte(finTx.localDate, from),
        lte(finTx.localDate, to),
      ),
    )
    .groupBy(bucket, finTx.categoryId)
    .all();
  return rows.map((r) => ({
    bucket: String(r.bucket),
    categoryId: r.categoryId,
    sumMinor: Number(r.sum),
    count: Number(r.n),
  }));
}

/** Сьогодні (YYYY-MM-DD) у поясі контексту. */
export const todayOf = (ctx: FinanceCtx) => localDateOf(ctx.now().getTime(), timeZoneOf(ctx));

const monthEnd = (month: string) => dayOf(month, daysInMonth(month));
const key = (id: string | null) => id ?? "";

// ── Структура ────────────────────────────────────────────────────────────

export interface StructureSub extends CategoryRef {
  totalMinor: number;
  /** Частка від усієї суми періоду, bp. */
  shareBp: number;
  count: number;
}

export interface StructureCategory extends StructureSub {
  /** Підкатегорії (і власні операції батька першим рядком); порожньо, якщо підкатегорій немає. */
  children: StructureSub[];
}

export interface StructureResult {
  kind: FlowKind;
  baseCurrency: string;
  /** Місяць, якщо період — місяць; інакше null. */
  month: string | null;
  from: string;
  to: string;
  totalMinor: number;
  count: number;
  categories: StructureCategory[];
  /** Стовпці для вибору місяця: `months` місяців до місяця кінця періоду включно. */
  months: { month: string; totalMinor: number; count: number }[];
}

const byTotal = <T extends { totalMinor: number; categoryId: string | null }>(a: T, b: T) =>
  b.totalMinor - a.totalMinor || key(a.categoryId).localeCompare(key(b.categoryId));

export const analyticsStructure = defineCommand({
  id: "finance.analytics.structure",
  summary:
    "Where the money goes: totals, shares (basis points) and counts per category with subcategories, for a month or a date range",
  input: z.object({
    month: z.string().regex(MONTH_RE, "YYYY-MM").optional().describe("defaults to this month"),
    from: z.string().regex(DATE_RE, "YYYY-MM-DD").optional(),
    to: z.string().regex(DATE_RE, "YYYY-MM-DD").optional(),
    kind: z.enum(["expense", "income"]).default("expense"),
    months: z.number().int().min(1).max(36).default(6).describe("month bars for the selector"),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<StructureResult> => {
    if (input.month && (input.from || input.to)) {
      throw new FinanceError("invalid", "Use either month or from/to");
    }
    const today = todayOf(ctx);
    const month = input.from || input.to ? null : (input.month ?? today.slice(0, 7));
    const from = month
      ? dayOf(month, 1)
      : (input.from ?? dayOf((input.to as string).slice(0, 7), 1));
    const to = month ? monthEnd(month) : (input.to ?? today);
    if (from > to) throw new FinanceError("invalid", "from is after to");
    const idx = await categoryIndex(ctx);
    const rows = await bucketTotals(ctx, input.kind, from, to, "day");

    const raw = new Map<string, { id: string | null; sum: number; n: number }>();
    for (const r of rows) {
      const id = r.categoryId && idx.get(r.categoryId) ? r.categoryId : null;
      const cur = raw.get(key(id)) ?? { id, sum: 0, n: 0 };
      cur.sum += r.sumMinor;
      cur.n += r.count;
      raw.set(key(id), cur);
    }
    const total = [...raw.values()].reduce((a, r) => a + r.sum, 0);
    const count = [...raw.values()].reduce((a, r) => a + r.n, 0);
    const groups = new Map<string, { top: string | null; subs: typeof raw }>();
    for (const r of raw.values()) {
      const top = idx.top(r.id);
      const g = groups.get(key(top)) ?? { top, subs: new Map() };
      g.subs.set(key(r.id), r);
      groups.set(key(top), g);
    }
    const sub = (id: string | null, sum: number, n: number): StructureSub => ({
      ...idx.ref(id),
      totalMinor: sum,
      shareBp: shareBp(sum, total),
      count: n,
    });
    const categories = [...groups.values()]
      .map((g) => {
        const subs = [...g.subs.values()];
        const sum = subs.reduce((a, r) => a + r.sum, 0);
        const n = subs.reduce((a, r) => a + r.n, 0);
        const hasChildren = subs.some((r) => r.id !== g.top);
        return {
          ...sub(g.top, sum, n),
          children: hasChildren
            ? subs
                .map((r) => sub(r.id, r.sum, r.n))
                // Власні операції батька — першими, далі підкатегорії за сумою.
                .sort((a, b) =>
                  a.categoryId === g.top ? -1 : b.categoryId === g.top ? 1 : byTotal(a, b),
                )
            : [],
        };
      })
      .sort(byTotal);

    const end = to.slice(0, 7);
    const first = addMonths(end, -(input.months - 1));
    const perMonth = await bucketTotals(ctx, input.kind, dayOf(first, 1), monthEnd(end), "month");
    const months = monthRange(first, end).map((m) => {
      const rs = perMonth.filter((r) => r.bucket === m);
      return {
        month: m,
        totalMinor: rs.reduce((a, r) => a + r.sumMinor, 0),
        count: rs.reduce((a, r) => a + r.count, 0),
      };
    });
    const { baseCurrency } = await readSettings(ctx);
    return {
      kind: input.kind,
      baseCurrency,
      month,
      from,
      to,
      totalMinor: total,
      count,
      categories,
      months,
    };
  },
});

// ── Динаміка ─────────────────────────────────────────────────────────────

export const DYNAMICS_RANGES = ["3m", "6m", "1y", "all"] as const;
export type DynamicsRange = (typeof DYNAMICS_RANGES)[number];

export interface DynamicsSeries extends CategoryRef {
  /** Суми по місяцях (`months`), мінімальні одиниці. */
  values: number[];
  /** Сума за весь період. */
  totalMinor: number;
}

export interface DynamicsGrowth extends CategoryRef {
  /** Точки спарклайна — суми по місяцях. */
  points: number[];
  /** Останній місяць проти першого місяця діапазону (до того самого дня, якщо останній неповний). */
  change: Change;
}

export interface DynamicsResult {
  kind: FlowKind;
  range: DynamicsRange;
  baseCurrency: string;
  months: string[];
  /** Усі категорії разом по місяцях. */
  totals: number[];
  /** Сума останнього місяця. */
  lastMinor: number;
  /** З чим порівнюємо: перший місяць діапазону до `uptoDay`. */
  compare: { month: string; uptoDay: number; totalMinor: number };
  /** Останній місяць проти `compare`; null, якщо в діапазоні один місяць. */
  change: Change | null;
  series: DynamicsSeries[];
  /** Категорії, що зросли, від найбільшого зростання (до 5). */
  grew: DynamicsGrowth[];
}

const RANGE_MONTHS: Record<Exclude<DynamicsRange, "all">, number> = { "3m": 3, "6m": 6, "1y": 12 };

export const analyticsDynamics = defineCommand({
  id: "finance.analytics.dynamics",
  summary:
    "Monthly totals per top category over 3m/6m/1y/all and which categories grew (last month vs the first one)",
  input: z.object({
    range: z.enum(DYNAMICS_RANGES).default("6m"),
    month: z.string().regex(MONTH_RE, "YYYY-MM").optional().describe("last month; this month"),
    kind: z.enum(["expense", "income"]).default("expense"),
    categories: z.array(z.string()).max(8).optional().describe("series to draw; default top"),
    top: z.number().int().min(1).max(8).default(4),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<DynamicsResult> => {
    const today = todayOf(ctx);
    const thisMonth = today.slice(0, 7);
    const end = input.month ?? thisMonth;
    let first: string;
    if (input.range === "all") {
      const row = await ctx.store.db
        .select({ d: min(finTx.localDate) })
        .from(finTx)
        .where(and(eq(finTx.isDeleted, false), eq(finTx.kind, input.kind)))
        .get();
      const earliest = row?.d ? row.d.slice(0, 7) : end;
      first = earliest;
      if (first > end) first = end;
      if (first < addMonths(end, -119)) first = addMonths(end, -119);
    } else {
      first = addMonths(end, -(RANGE_MONTHS[input.range] - 1));
    }
    const months = monthRange(first, end);
    const idx = await categoryIndex(ctx);
    const rows = await bucketTotals(ctx, input.kind, dayOf(first, 1), monthEnd(end), "month");

    const perCat = new Map<string, { id: string | null; values: number[] }>();
    const totals = months.map(() => 0);
    for (const r of rows) {
      const i = months.indexOf(r.bucket);
      if (i < 0) continue;
      const top = idx.top(r.categoryId);
      const cur = perCat.get(key(top)) ?? { id: top, values: months.map(() => 0) };
      cur.values[i] = (cur.values[i] ?? 0) + r.sumMinor;
      totals[i] = (totals[i] ?? 0) + r.sumMinor;
      perCat.set(key(top), cur);
    }

    // Неповний останній місяць порівнюємо з першим до того самого дня, як summary.month.
    const uptoDay =
      end === thisMonth ? Math.min(Number(today.slice(8)), daysInMonth(first)) : daysInMonth(first);
    const baseByCat = new Map<string, number>();
    if (uptoDay < daysInMonth(first) && months.length > 1) {
      const part = await bucketTotals(
        ctx,
        input.kind,
        dayOf(first, 1),
        dayOf(first, uptoDay),
        "month",
      );
      for (const r of part) {
        const k = key(idx.top(r.categoryId));
        baseByCat.set(k, (baseByCat.get(k) ?? 0) + r.sumMinor);
      }
    } else {
      for (const [k, c] of perCat) baseByCat.set(k, c.values[0] ?? 0);
    }
    const baseTotal = [...baseByCat.values()].reduce((a, v) => a + v, 0);
    const last = totals.at(-1) ?? 0;

    const all = [...perCat.values()].map((c) => ({
      ...idx.ref(c.id),
      values: c.values,
      totalMinor: c.values.reduce((a, v) => a + v, 0),
    }));
    all.sort(byTotal);
    let series: DynamicsSeries[];
    if (input.categories?.length) {
      const wanted = [...new Set(input.categories.map((id) => key(idx.top(id) ?? id)))];
      series = wanted.map(
        (k) =>
          all.find((s) => key(s.categoryId) === k) ?? {
            ...idx.ref(k || null),
            values: months.map(() => 0),
            totalMinor: 0,
          },
      );
    } else {
      series = all.filter((s) => s.totalMinor > 0).slice(0, input.top);
    }

    const grew: DynamicsGrowth[] =
      months.length < 2
        ? []
        : all
            .map((s) => ({
              ...idx.ref(s.categoryId),
              points: s.values,
              change: changeBetween(s.values.at(-1) ?? 0, baseByCat.get(key(s.categoryId)) ?? 0),
            }))
            .filter((g) => g.change.deltaMinor > 0)
            .sort((a, b) => {
              // Нові категорії (з нуля, % немає) — після тих, що мають %.
              const pa = a.change.pctBp ?? Number.NEGATIVE_INFINITY;
              const pb = b.change.pctBp ?? Number.NEGATIVE_INFINITY;
              return pb - pa || b.change.deltaMinor - a.change.deltaMinor;
            })
            .slice(0, 5);

    const { baseCurrency } = await readSettings(ctx);
    return {
      kind: input.kind,
      range: input.range,
      baseCurrency,
      months,
      totals,
      lastMinor: last,
      compare: { month: first, uptoDay, totalMinor: baseTotal },
      change: months.length < 2 ? null : changeBetween(last, baseTotal),
      series,
      grew,
    };
  },
});

// ── Підсумок ─────────────────────────────────────────────────────────────

export interface StackedBar {
  /** Підпис: YYYY-MM для місяців або перший день тижня. */
  from: string;
  to: string;
  totalMinor: number;
  /** Суми категорій верхнього рівня, за спаданням. */
  categories: { categoryId: string | null; totalMinor: number }[];
}

export interface NetWorthAccount {
  accountId: string;
  name: string;
  currency: string;
  balanceMinor: number;
  /** У базовій валюті; null — курсу немає. */
  baseMinor: number | null;
}

export interface SummaryResult {
  month: string;
  baseCurrency: string;
  /** Чистий капітал сьогодні: сума балансів рахунків у базовій валюті. */
  netWorthMinor: number;
  netWorthAsOf: string;
  accounts: NetWorthAccount[];
  /** Рахунки в іншій валюті без курсу — не входять у `netWorthMinor`. */
  unconverted: string[];
  expense: { totalMinor: number; count: number };
  income: { totalMinor: number; count: number };
  /** income − expense за місяць. */
  netMinor: number;
  /** Скільки днів місяця показуємо (сьогодні — для поточного). */
  uptoDay: number;
  /** Капітал на початок місяця: `netWorthMinor` мінус доходи й витрати з 1-го числа. */
  openingMinor: number;
  /** Капітал на кінець кожного дня 1..uptoDay: `openingMinor` + наростаючий підсумок. */
  balance: number[];
  /** Витрати по тижнях місяця (пн–нд, обрізані межами місяця), stacked за категоріями. */
  weeks: StackedBar[];
  /** Витрати за 6 місяців до `month` включно, stacked за категоріями. */
  months: StackedBar[];
  /** Категорії зі стовпців — за сумою за 6 місяців. */
  legend: CategoryRef[];
}

/** Курс валюти до базової: із `ctx.rates` на сьогодні або останній знімок в операціях. */
async function rateToBase(
  ctx: FinanceCtx,
  currency: string,
  base: string,
  today: string,
): Promise<string | null> {
  const r = ctx.rates ? await ctx.rates(currency, base, today) : null;
  if (r && isRate(r)) return r;
  const row = await ctx.store.db
    .select({ fx: finTx.fxRate })
    .from(finTx)
    .where(and(eq(finTx.isDeleted, false), eq(finTx.currency, currency)))
    .orderBy(desc(finTx.occurredAt))
    .get();
  return row?.fx && isRate(row.fx) ? row.fx : null;
}

function stack(rows: Bucket[], idx: CategoryIndex, from: string, to: string): StackedBar {
  const m = new Map<string, { categoryId: string | null; totalMinor: number }>();
  for (const r of rows) {
    if (r.bucket < from || r.bucket > to) continue;
    const top = idx.top(r.categoryId);
    const cur = m.get(key(top)) ?? { categoryId: top, totalMinor: 0 };
    cur.totalMinor += r.sumMinor;
    m.set(key(top), cur);
  }
  const categories = [...m.values()].sort(byTotal);
  return { from, to, totalMinor: categories.reduce((a, c) => a + c.totalMinor, 0), categories };
}

export const analyticsSummary = defineCommand({
  id: "finance.analytics.summary",
  summary:
    "Big picture for a month: net worth now, expenses vs incomes with counts, running balance by day, stacked expenses per week and per month",
  input: z.object({
    month: z.string().regex(MONTH_RE, "YYYY-MM").optional().describe("defaults to this month"),
  }),
  mutates: false,
  run: async (input, ctx: FinanceCtx): Promise<SummaryResult> => {
    const today = todayOf(ctx);
    const thisMonth = today.slice(0, 7);
    const month = input.month ?? thisMonth;
    const days = daysInMonth(month);
    const uptoDay = month === thisMonth ? Number(today.slice(8)) : month < thisMonth ? days : 0;
    const { baseCurrency } = await readSettings(ctx);
    const idx = await categoryIndex(ctx);

    const accounts: NetWorthAccount[] = [];
    const unconverted: string[] = [];
    let netWorth = 0;
    for (const a of await accountsWithBalances(ctx, true)) {
      let baseMinor: number | null = a.balanceMinor;
      if (a.currency !== baseCurrency) {
        const rate = await rateToBase(ctx, a.currency, baseCurrency, today);
        baseMinor = rate ? convertMinor(a.balanceMinor, a.currency, baseCurrency, rate) : null;
      }
      if (baseMinor === null) unconverted.push(a.id);
      else netWorth += baseMinor;
      accounts.push({
        accountId: a.id,
        name: a.name,
        currency: a.currency,
        balanceMinor: a.balanceMinor,
        baseMinor,
      });
    }

    const from = dayOf(month, 1);
    const to = dayOf(month, days);
    const exp = await bucketTotals(ctx, "expense", from, to, "day");
    const inc = await bucketTotals(ctx, "income", from, to, "day");
    const sum = (rs: Bucket[]) => rs.reduce((a, r) => a + r.sumMinor, 0);
    const cnt = (rs: Bucket[]) => rs.reduce((a, r) => a + r.count, 0);
    const daily = new Array<number>(days).fill(0);
    const addDay = (date: string, v: number) => {
      const i = Number(date.slice(8)) - 1;
      daily[i] = (daily[i] ?? 0) + v;
    };
    for (const r of inc) addDay(r.bucket, r.sumMinor);
    for (const r of exp) addDay(r.bucket, -r.sumMinor);
    // Капітал на початок місяця: сьогоднішній мінус усі доходи й витрати з 1-го числа
    // (перекази капітал не змінюють; курсові різниці між валютами не враховуються).
    const since = async (kind: FlowKind) =>
      sum(await bucketTotals(ctx, kind, from, "9999-12-31", "month"));
    const openingMinor = netWorth - ((await since("income")) - (await since("expense")));
    let acc = openingMinor;
    const balance = daily.slice(0, uptoDay).map((v) => {
      acc += v;
      return acc;
    });

    const weeks: StackedBar[] = [];
    let start = 1;
    for (let d = 1; d <= days; d++) {
      const last = d === days || weekdayOf(dayOf(month, d + 1)) === 0;
      if (last) {
        weeks.push(stack(exp, idx, dayOf(month, start), dayOf(month, d)));
        start = d + 1;
      }
    }

    const first = addMonths(month, -5);
    const perMonth = await bucketTotals(ctx, "expense", dayOf(first, 1), to, "month");
    const months = monthRange(first, month).map((m) => {
      const bar = stack(perMonth, idx, m, m);
      return bar;
    });
    const legendTotals = new Map<string, number>();
    for (const b of months) {
      for (const c of b.categories) {
        legendTotals.set(
          key(c.categoryId),
          (legendTotals.get(key(c.categoryId)) ?? 0) + c.totalMinor,
        );
      }
    }
    const legend = [...legendTotals.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([k]) => idx.ref(k || null));

    return {
      month,
      baseCurrency,
      netWorthMinor: netWorth,
      netWorthAsOf: today,
      accounts,
      unconverted,
      expense: { totalMinor: sum(exp), count: cnt(exp) },
      income: { totalMinor: sum(inc), count: cnt(inc) },
      netMinor: sum(inc) - sum(exp),
      uptoDay,
      openingMinor,
      balance,
      weeks,
      months,
      legend,
    };
  },
});
