import type { Tx } from "@study/finance-module";
import { describe, expect, it } from "vitest";
import {
  addInput,
  amountMinor,
  amountText,
  baseByRate,
  draftFromTx,
  invalidTxFields,
  newTxDraft,
  rateValue,
  updateInput,
} from "./txForm";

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

  it("transfer: received amount defaults to the sent one and is required across currencies", () => {
    const d = { ...newTxDraft("transfer", "a1", "2026-12-12"), amount: "100", toAccountId: "a2" };
    expect(addInput({ ...d, categoryId: "c1", tag: " x " }, "2026-12-12")).toEqual({
      kind: "transfer",
      amount: "100",
      accountId: "a1",
      toAccountId: "a2",
      toAmount: "100",
      tag: "x",
    });
    expect(invalidTxFields(d, { from: "UAH", to: "UAH" })).toEqual([]);
    expect(invalidTxFields(d, { from: "UAH", to: "USD" })).toEqual(["toAmount"]);
    expect(invalidTxFields({ ...d, toAccountId: "a1" }, { from: "UAH", to: "UAH" })).toEqual([
      "toAccount",
    ]);
    const cross = { ...tx, kind: "transfer", toAccountId: "a2", toAmountMinor: 300 } as Tx;
    expect(draftFromTx(cross, "USD")).toMatchObject({ toAccountId: "a2", toAmount: "3" });
    expect(draftFromTx({ ...cross, toAmountMinor: 12550 }).toAmount).toBe("");
  });

  it("manual rate", () => {
    expect(rateValue("41,50")).toBe("41.5");
    expect(rateValue(" ")).toBeUndefined();
    expect(rateValue("0")).toBeNull();
    expect(rateValue("abc")).toBeNull();
    expect(baseByRate(1000, "USD", "UAH", "41,5")).toBe(41500);
    const d = { ...draftFromTx(tx), fxRate: "41,5", tag: "" };
    expect(updateInput("t1", d, tx)).toMatchObject({ fxRate: "41.5", tag: null });
  });
});
