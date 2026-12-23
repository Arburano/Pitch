import { daysInMonth } from "@study/finance-module";
import { shiftMonth } from "./format";

/** Одна демо-операція: категорія — за назвою з типових (`DEFAULT_CATEGORIES`). */
export interface DemoTx {
  kind: "expense" | "income";
  category: string;
  /** У мінімальних одиницях (копійки). */
  amountMinor: number;
  date: string;
  title?: string;
  account?: "card" | "cash";
  tag?: string;
}

/** Детермінований ГПВЧ (mulberry32): демо-дані однакові для того самого місяця. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `trend` — зміна суми за місяць у відсотках (Динаміка й «Зросли» мають що показати). */
const EXPENSES: {
  category: string;
  min: number;
  max: number;
  p: number;
  title?: string;
  trend?: number;
  tag?: string;
}[] = [
  { category: "Продукти", min: 180, max: 1400, p: 0.75, title: "Сільпо", trend: 2 },
  { category: "Кафе", min: 90, max: 520, p: 0.5, title: "Кава", trend: 9 },
  { category: "Транспорт", min: 30, max: 380, p: 0.45, title: "Uklon" },
  { category: "Розваги", min: 150, max: 900, p: 0.12, tag: "Вихідні" },
  { category: "Здоров'я", min: 200, max: 1600, p: 0.06, title: "Аптека" },
  { category: "Покупки", min: 300, max: 3200, p: 0.1 },
];

/** Скільки місяців історії в демо (разом із поточним). */
export const DEMO_MONTHS = 6;

/**
 * Демо-журнал для браузерного mock: `months − 1` повних попередніх місяців і поточний до `today`
 * включно. Гроші — цілі гривні × 100, жодних дробів.
 */
export function demoPlan(today: string, months = DEMO_MONTHS): DemoTx[] {
  const month = today.slice(0, 7);
  const out: DemoTx[] = [];
  for (let k = months - 1; k >= 0; k--) {
    const m = shiftMonth(month, -k);
    const last = m === month ? Number(today.slice(8)) : daysInMonth(m);
    const rand = rng(Number(m.replace("-", "")));
    const day = (d: number) => `${m}-${String(d).padStart(2, "0")}`;
    out.push({
      kind: "expense",
      category: "Житло",
      amountMinor: 1_250_000,
      date: day(1),
      title: "Оренда",
    });
    if (last >= 10)
      out.push({ kind: "income", category: "Зарплата", amountMinor: 3_050_000, date: day(10) });
    if (last >= 20)
      out.push({ kind: "income", category: "Фріланс", amountMinor: 800_000, date: day(20) });
    out.push({ kind: "income", category: "Кешбек", amountMinor: 120_000, date: day(1) });
    if (last >= 5)
      out.push({
        kind: "expense",
        category: "Підписки",
        amountMinor: 29_900,
        date: day(5),
        title: "Spotify",
      });
    for (let d = 1; d <= last; d++) {
      for (const e of EXPENSES) {
        if (rand() > e.p) continue;
        const base = Math.round(e.min + rand() * (e.max - e.min));
        const uah = Math.round((base * (100 - (e.trend ?? 0) * k)) / 100);
        out.push({
          kind: "expense",
          category: e.category,
          amountMinor: uah * 100,
          date: day(d),
          ...(e.title ? { title: e.title } : {}),
          ...(e.tag ? { tag: e.tag } : {}),
          // Готівкою — лише останні два місяці, щоб баланс готівки не пішов у мінус.
          ...(k <= 1 && (e.category === "Транспорт" || e.category === "Кафе")
            ? { account: "cash" as const }
            : {}),
        });
      }
    }
  }
  return out;
}

/** Демо-ліміт: місяць, загальний ліміт і ліміти категорій (копійки). */
export interface DemoBudget {
  month: string;
  totalMinor: number;
  categories: Record<string, number>;
}

/**
 * Бюджети демо: з найстарішого місяця, змінені два місяці тому й у поточному
 * (між ними місяці успадковують попередній набір).
 */
export function demoBudgets(today: string, months = DEMO_MONTHS): DemoBudget[] {
  const month = today.slice(0, 7);
  const base = { Житло: 1_300_000, Продукти: 1_600_000, Кафе: 400_000, Транспорт: 300_000 };
  return [
    { month: shiftMonth(month, -(months - 1)), totalMinor: 4_800_000, categories: base },
    {
      month: shiftMonth(month, -2),
      totalMinor: 5_100_000,
      categories: { ...base, Кафе: 450_000, Розваги: 200_000 },
    },
    {
      month,
      totalMinor: 5_100_000,
      categories: { ...base, Кафе: 500_000, Розваги: 200_000, Покупки: 500_000 },
    },
  ];
}

/** Демо-підписка: дата — зсув від сьогодні в днях; сума — у мінімальних одиницях валюти. */
export interface DemoSub {
  title: string;
  amountMinor: number;
  currency: string;
  period: "week" | "month" | "quarter" | "year";
  /** next_charge_on = сьогодні + inDays (від'ємне — пропущене, наздожене settle). */
  inDays: number;
  active?: boolean;
  remindDaysBefore?: number;
}

/** 8 підписок без реальних брендів: дві в USD, одна щотижнева, одна річна, одна на паузі. */
export const DEMO_SUBS: readonly DemoSub[] = [
  { title: "Музика Family", amountMinor: 18_900, currency: "UAH", period: "month", inDays: 0 },
  { title: "Хмара 50 ГБ", amountMinor: 4_900, currency: "UAH", period: "month", inDays: 1 },
  { title: "Мобільний зв'язок", amountMinor: 25_000, currency: "UAH", period: "month", inDays: 3 },
  { title: "Басейн", amountMinor: 20_000, currency: "UAH", period: "week", inDays: -9 },
  { title: "Кіносервіс", amountMinor: 999, currency: "USD", period: "month", inDays: 7 },
  { title: "Відео Premium", amountMinor: 14_900, currency: "UAH", period: "month", inDays: 10 },
  { title: "Хостинг сайту", amountMinor: 5_900, currency: "USD", period: "year", inDays: 64 },
  {
    title: "Онлайн-курс",
    amountMinor: 40_000,
    currency: "UAH",
    period: "month",
    inDays: 12,
    active: false,
  },
];

export interface DemoSavingsAccount {
  name: string;
  kind: "broker" | "deposit" | "crypto";
  currency: string;
  icon: string;
  institution?: string;
  /** Внесено на рахунок (мінімальні одиниці валюти рахунку). */
  openingBalanceMinor: number;
  /** Депозит: ставка в bp і строк (місяців від сьогодні). */
  rateBp?: number;
  maturesInMonths?: number;
  holdings?: {
    symbol: string;
    asset: "stock" | "etf" | "fund" | "crypto" | "bond";
    quantity: string;
    costMinor: number;
    currency: string;
  }[];
}

/**
 * Демо «Заощаджень»: брокер у USD з 5 позиціями (внесено $5 000, куплено на $4 724 —
 * $276 вільні), два гривневі депозити, крипто-гаманець (BTC, ETH). Ціни — з фікстур ринку
 * (`platform/mockMarket.ts`), не ринкові.
 */
export const DEMO_SAVINGS: { accounts: readonly DemoSavingsAccount[] } = {
  accounts: [
    {
      name: "Interactive Brokers",
      kind: "broker",
      currency: "USD",
      icon: "monitoring",
      openingBalanceMinor: 500_000,
      holdings: [
        { symbol: "VOO", asset: "etf", quantity: "4", costMinor: 182_000, currency: "USD" },
        { symbol: "AAPL", asset: "stock", quantity: "3.5", costMinor: 79_800, currency: "USD" },
        { symbol: "MSFT", asset: "stock", quantity: "2", costMinor: 86_000, currency: "USD" },
        { symbol: "VXUS", asset: "etf", quantity: "12", costMinor: 74_400, currency: "USD" },
        { symbol: "BND", asset: "etf", quantity: "7", costMinor: 50_200, currency: "USD" },
      ],
    },
    {
      name: "Депозит Mono",
      kind: "deposit",
      currency: "UAH",
      icon: "account_balance",
      institution: "monobank",
      openingBalanceMinor: 15_000_000,
      rateBp: 1350,
      maturesInMonths: 3,
    },
    {
      name: "Ощадний ПриватБанк",
      kind: "deposit",
      currency: "UAH",
      icon: "account_balance",
      institution: "ПриватБанк",
      openingBalanceMinor: 6_000_000,
      rateBp: 1100,
      maturesInMonths: 8,
    },
    {
      name: "Крипто-гаманець",
      kind: "crypto",
      currency: "USD",
      icon: "currency_bitcoin",
      openingBalanceMinor: 260_000,
      holdings: [
        { symbol: "BTC", asset: "crypto", quantity: "0.031", costMinor: 140_000, currency: "USD" },
        { symbol: "ETH", asset: "crypto", quantity: "0.85", costMinor: 120_000, currency: "USD" },
      ],
    },
  ],
};
