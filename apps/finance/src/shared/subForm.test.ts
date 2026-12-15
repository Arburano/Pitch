import type { Subscription } from "@study/finance-module";
import { describe, expect, it } from "vitest";
import { draftFromSub, invalidSubFields, monthGrid, newSubDraft, subInput } from "./subForm";

const sub = {
  id: "s1",
  title: "Кіносервіс",
  amountMinor: 999,
  currency: "USD",
  accountId: "a1",
  categoryId: "c1",
  period: "month",
  every: 1,
  nextChargeOn: "2026-12-19",
  remindDaysBefore: 1,
  active: true,
  note: null,
} as Subscription;

describe("subForm", () => {
  it("round-trips a subscription through the draft", () => {
    const d = draftFromSub(sub);
    expect(d).toMatchObject({ amount: "9,99", every: "1", note: "" });
    expect(subInput(d, "s1")).toEqual({
      id: "s1",
      title: "Кіносервіс",
      amountMinor: 999,
      currency: "USD",
      accountId: "a1",
      period: "month",
      every: 1,
      nextChargeOn: "2026-12-19",
      remindDaysBefore: 1,
      active: true,
      categoryId: "c1",
      note: null,
    });
  });

  it("validates title, amount, every and date", () => {
    const d = newSubDraft({
      today: "2026-12-15",
      accountId: "a1",
      currency: "UAH",
      categoryId: null,
    });
    expect(invalidSubFields(d)).toEqual(["title", "amount"]);
    const ok = { ...d, title: "Хмара", amount: "49" };
    expect(invalidSubFields(ok)).toEqual([]);
    expect(subInput(ok)).toEqual({
      title: "Хмара",
      amountMinor: 4_900,
      currency: "UAH",
      accountId: "a1",
      period: "month",
      every: 1,
      nextChargeOn: "2026-12-15",
      remindDaysBefore: 1,
      active: true,
    });
    expect(invalidSubFields({ ...ok, every: "0" })).toEqual(["every"]);
    expect(invalidSubFields({ ...ok, every: "2.5" })).toEqual(["every"]);
    expect(invalidSubFields({ ...ok, nextChargeOn: "2026-02-30" })).toEqual(["nextChargeOn"]);
    expect(invalidSubFields({ ...ok, amount: "1,234", currency: "UAH" })).toEqual(["amount"]);
  });

  it("lays out the month from Monday", () => {
    // 1 грудня 2026 — вівторок: одна порожня клітинка.
    const g = monthGrid("2026-12");
    expect(g[0]).toBeNull();
    expect(g[1]).toBe("2026-12-01");
    expect(g).toHaveLength(32);
    // 1 лютого 2026 — неділя.
    expect(monthGrid("2026-02").indexOf("2026-02-01")).toBe(6);
  });
});
