import type { Tx, TxListResult } from "@study/finance-module";
import { groupByDay } from "@study/finance-module";
import { describe, expect, it } from "vitest";
import {
  cleanFilter,
  filterList,
  indexCategories,
  NO_CATEGORY,
  ownKey,
  periodInput,
  periodLabel,
  periodOf,
  topCategory,
  withPeriod,
} from "./ops";

const cats = [
  { id: "food", parentId: null },
  { id: "cafe", parentId: "food" },
  { id: "loop1", parentId: "loop2" },
  { id: "loop2", parentId: "loop1" },
];
const tx = (id: string, categoryId: string | null, title: string, date = "2026-12-01") =>
  ({
    id,
    kind: "expense",
    categoryId,
    title,
    note: null,
    counterparty: null,
    tag: null,
    localDate: date,
    baseAmountMinor: 100,
  }) as unknown as Tx;
const list: TxListResult = {
  baseCurrency: "UAH",
  ...groupByDay([
    tx("1", "food", "Сільпо", "2026-12-02"),
    tx("2", "cafe", "Кава"),
    tx("3", null, "Кава на заправці"),
    tx("4", "deleted", "Щось"),
  ]),
};
const ids = (f: { q?: string; category?: string }) =>
  filterList(list, cats, f).days.flatMap((d) => d.items.map((i) => i.id));

describe("operations filter", () => {
  it("a category includes its subcategories; own and none are exact", () => {
    expect(ids({ category: "food" })).toEqual(["1", "2"]);
    expect(ids({ category: "cafe" })).toEqual(["2"]);
    expect(ids({ category: ownKey("food") })).toEqual(["1"]);
    expect(ids({ category: NO_CATEGORY })).toEqual(["3", "4"]);
  });

  it("combines text and category and recomputes totals", () => {
    const r = filterList(list, cats, { q: "КАВА", category: NO_CATEGORY });
    expect(r).toMatchObject({ count: 1, totals: { expenseMinor: 100 } });
    expect(filterList(list, cats, { q: "  " })).toBe(list);
  });

  it("survives a cycle in parents", () => {
    expect(topCategory("loop1", indexCategories(cats))).toBe("loop2");
  });

  it("periods: the current month is the default and stays out of the route", () => {
    const now = "2026-12";
    expect(periodOf(undefined, now)).toEqual({ type: "month", month: now });
    const f = { from: "2026-11-05", to: "2026-12-04", tag: "x" };
    expect(periodInput(periodOf(f, now))).toEqual({ from: f.from, to: f.to });
    expect(withPeriod(f, { type: "month", month: now }, now)).toEqual({ tag: "x" });
    expect(withPeriod(f, { type: "all" }, now)).toEqual({ tag: "x", all: true });
    expect(cleanFilter({ q: "", tag: "x" })).toEqual({ tag: "x" });
    expect(periodLabel(periodOf(f, now), "en", "")).toBe("5 Nov – 4 Dec 2026");
    expect(periodLabel({ type: "range", from: "2025-12-31", to: "2026-01-02" }, "en", "")).toBe(
      "31 Dec 2025 – 2 Jan 2026",
    );
  });
});
