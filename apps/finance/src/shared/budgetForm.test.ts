import type { Budget } from "@study/finance-module";
import { describe, expect, it } from "vitest";
import { budgetOps, draftFromBudgets, invalidFields } from "./budgetForm";

const row = (categoryId: string | null, limitMinor: number) =>
  ({ id: `b-${categoryId}`, month: "2026-12", categoryId, limitMinor }) as Budget;

describe("budget form", () => {
  it("fills fields from current limits", () => {
    expect(draftFromBudgets([row(null, 5100000), row("cafe", 400050)], "UAH")).toEqual({
      total: "51000",
      cafe: "4000,50",
    });
  });

  it("sets changed fields and deletes cleared ones", () => {
    const items = [row(null, 5100000), row("cafe", 400000), row("home", 1000000)];
    const ops = budgetOps(items, { total: "52 000", cafe: "4000", home: "", fun: "1500" }, "UAH");
    expect(ops).toEqual([
      { op: "set", categoryId: "fun", limitMinor: 150000 },
      { op: "set", categoryId: null, limitMinor: 5200000 },
      { op: "delete", categoryId: "home" },
    ]);
    expect(budgetOps(items, draftFromBudgets(items, "UAH"), "UAH")).toEqual([]);
  });

  it("flags invalid amounts and skips them", () => {
    const draft = { total: "abc", cafe: "0", home: "" };
    expect(invalidFields(draft, "UAH").sort()).toEqual(["cafe", "total"]);
    expect(budgetOps([row(null, 100)], draft, "UAH")).toEqual([]);
  });
});
