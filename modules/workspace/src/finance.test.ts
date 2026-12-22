import { Registry } from "@study/commands";
import { openStore, pendingCount } from "@study/db";
import { createNodeExecutor } from "@study/db/node";
import {
  type Category,
  FINANCE_SYNC_TABLES,
  type FinanceCtx,
  financeCommands,
} from "@study/finance-module";
import { syncOnce } from "@study/sync";
import { createDemoConnector, DEMO_SYNC_KEY } from "@study/sync/demo";
import { describe, expect, it } from "vitest";
import {
  type FinanceToday,
  WORKSPACE_SYNC_TABLES,
  type WorkspaceCtx,
  workspaceCommands,
} from "./index";

const NOW = Date.parse("2026-12-21T08:00:00+02:00");

async function both() {
  const connector = createDemoConnector({ delayMs: 0 });
  const app = async (commands: readonly unknown[], tables: typeof WORKSPACE_SYNC_TABLES) => {
    const store = await openStore(createNodeExecutor(), { deviceKind: "pc", now: () => NOW });
    const ctx = { store, now: () => new Date(NOW), timeZone: "Europe/Kyiv" };
    const registry = new Registry<FinanceCtx & WorkspaceCtx>([...commands] as never);
    const run = async <T>(id: string, input: unknown = {}, caller: "user" | "agent" = "user") => {
      const r = await registry.invoke(id, input, ctx, { caller });
      if (r.status !== "done") throw new Error("not done");
      return r.output as T;
    };
    const sync = () => syncOnce(store, connector("demo"), { apiKey: DEMO_SYNC_KEY, tables });
    return { store, run, sync };
  };
  const finance = await app(financeCommands, FINANCE_SYNC_TABLES);
  const ws = await app(workspaceCommands, WORKSPACE_SYNC_TABLES);
  const pass = async () => {
    await finance.sync();
    await ws.sync();
  };
  return { finance, ws, pass };
}

const today = (ws: Awaited<ReturnType<typeof both>>["ws"], input = {}) =>
  ws.run<FinanceToday | null>("ws.finance.today", input);

describe("Finance → sync → Today", () => {
  it("is null until Finance data arrives", async () => {
    const { ws } = await both();
    expect(await today(ws)).toBeNull();
  });

  it("shows the nearest charges and the month against the budget", async () => {
    const { finance, ws, pass } = await both();
    await finance.run("finance.setup");
    const add = (title: string, amount: string, nextChargeOn: string, extra = {}) =>
      finance.run("finance.sub.add", { title, amount, nextChargeOn, ...extra });
    await add("Хмара", "49", "2026-12-28");
    await add("Музика", "189", "2026-12-22");
    await add("Далеко", "10", "2026-12-29");
    await add("Пауза", "10", "2026-12-22", { active: false });
    // Прострочена дата, яку Finance ще не пересунув: далі за розкладом — 23 грудня.
    await add("Кіно", "9.99", "2026-11-23", { currency: "USD" });
    const cats = await finance.run<Category[]>("finance.category.list");
    const food = cats.find((c) => c.name === "Продукти")?.id;
    await finance.run("finance.tx.add", { kind: "expense", amount: "1200", categoryId: food });
    await pass();
    const f = await today(ws);
    expect(f?.charges.map((c) => [c.title, c.date, c.amountMinor, c.currency])).toEqual([
      ["Музика", "2026-12-22", 18_900, "UAH"],
      ["Кіно", "2026-12-23", 999, "USD"],
      ["Хмара", "2026-12-28", 4_900, "UAH"],
    ]);
    expect(f).toMatchObject({ month: "2026-12", spentMinor: 120_000, limitMinor: null });

    await finance.run("finance.budget.set", { month: "2026-12", limit: "1000" });
    await pass();
    expect(await today(ws, { days: 0 })).toMatchObject({
      charges: [],
      baseCurrency: "UAH",
      limitMinor: 100_000,
      over: true,
    });
  });

  it("does not take accounts and holdings and writes nothing back", async () => {
    const { finance, ws, pass } = await both();
    await finance.run("finance.setup");
    await pass();
    const before = await pendingCount(ws.store);
    await today(ws);
    expect(await pendingCount(ws.store)).toBe(before);
    expect(WORKSPACE_SYNC_TABLES).not.toContain("fin_account");
    expect(WORKSPACE_SYNC_TABLES).not.toContain("fin_holding");
  });

  it("refuses the agent", async () => {
    const { ws } = await both();
    await expect(ws.run("ws.finance.today", {}, "agent")).rejects.toThrow(/not available/);
  });
});
