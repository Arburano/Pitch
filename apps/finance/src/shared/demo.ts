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

const EXPENSES: { category: string; min: number; max: number; p: number; title?: string }[] = [
  { category: "Продукти", min: 180, max: 1400, p: 0.75, title: "Сільпо" },
  { category: "Кафе", min: 90, max: 520, p: 0.5, title: "Кава" },
  { category: "Транспорт", min: 30, max: 380, p: 0.45, title: "Uklon" },
  { category: "Розваги", min: 150, max: 900, p: 0.12 },
  { category: "Здоров'я", min: 200, max: 1600, p: 0.06, title: "Аптека" },
  { category: "Покупки", min: 300, max: 3200, p: 0.1 },
];

/**
 * Демо-журнал для браузерного mock: увесь попередній місяць і поточний до `today` включно.
 * Гроші — цілі гривні × 100, жодних дробів.
 */
export function demoPlan(today: string): DemoTx[] {
  const month = today.slice(0, 7);
  const prev = shiftMonth(month, -1);
  const out: DemoTx[] = [];
  for (const m of [prev, month]) {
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
        const uah = Math.round(e.min + rand() * (e.max - e.min));
        out.push({
          kind: "expense",
          category: e.category,
          amountMinor: uah * 100,
          date: day(d),
          ...(e.title ? { title: e.title } : {}),
          ...(e.category === "Транспорт" || e.category === "Кафе"
            ? { account: "cash" as const }
            : {}),
        });
      }
    }
  }
  return out;
}
