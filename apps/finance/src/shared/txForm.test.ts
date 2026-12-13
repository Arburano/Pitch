import type { Tx } from "@study/finance-module";
import { describe, expect, it } from "vitest";
import { addInput, amountMinor, amountText, draftFromTx, updateInput } from "./txForm";

const tx = {
  id: "t1",
  kind: "expense",
  amountMinor: 12550,
  currency: "UAH",
  accountId: "a1",
  categoryId: "c1",
  localDate: "2026-12-10",
  note: null,
} as unknown as Tx;

describe("tx form", () => {
  it("shows and parses amounts without floats", () => {
    expect(amountText(12550, "UAH")).toBe("125,50");
    expect(amountText(300000, "UAH")).toBe("3000");
    expect(amountMinor("1 234,56", "UAH")).toBe(123456);
    expect(amountMinor("0", "UAH")).toBeNull();
    expect(amountMinor("abc", "UAH")).toBeNull();
    expect(amountMinor("", "UAH")).toBeNull();
  });

  it("builds add input; today means now", () => {
    const d = { ...draftFromTx(tx), date: "2026-12-12", note: "  " };
    expect(addInput(d, "2026-12-12")).toEqual({
      kind: "expense",
      amount: "125,50",
      accountId: "a1",
      categoryId: "c1",
    });
    expect(addInput({ ...d, date: "2026-12-01" }, "2026-12-12")).toMatchObject({
      occurredAt: "2026-12-01",
    });
  });

  it("keeps the time of an edited operation unless the date changed", () => {
    const d = draftFromTx(tx);
    expect(updateInput("t1", d, tx)).not.toHaveProperty("occurredAt");
    expect(updateInput("t1", { ...d, date: "2026-12-11", note: "x" }, tx)).toMatchObject({
      occurredAt: "2026-12-11",
      note: "x",
    });
  });
});
