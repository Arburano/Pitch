import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getMeta } from "@study/db";
import { type FinanceCtx, repos } from "@study/finance-module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FinanceCliError, financeDbPath, openFinance, resolveFinanceNames } from "./finance";

describe("finance CLI host", () => {
  let dir: string;
  let ctx: FinanceCtx;
  let close: () => void;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "life_fin"));
    const opened = await openFinance(join(dir, "nested", "finance.sqlite"), {
      timeZone: "Europe/Kyiv",
    });
    ctx = { store: opened.store, now: () => new Date(), timeZone: "Europe/Kyiv" };
    close = opened.close;
  });
  afterAll(async () => {
    close();
    await rm(dir, { recursive: true, force: true });
  });

  it("prefers LIFE_FINANCE_DB, else finance.sqlite next to config.json", () => {
    expect(financeDbPath({ LIFE_FINANCE_DB: "/x/f.sqlite" })).toBe("/x/f.sqlite");
    expect(financeDbPath({ XDG_CONFIG_HOME: "/cfg" })).toBe(
      join("/cfg", "lifeos", "finance.sqlite"),
    );
  });

  it("runs setup once on first open", async () => {
    expect(await getMeta(ctx.store.db, "finance_cli_setup")).not.toBeNull();
    const { accounts, categories } = repos(ctx);
    expect((await accounts.list()).map((a) => a.name)).toEqual(["Картка"]);
    const n = (await categories.list()).length;
    expect(n).toBeGreaterThan(0);

    // Користувач видалив типову категорію — повторне відкриття її не повертає.
    const first = (await categories.list())[0];
    if (!first) throw new Error("no categories");
    await categories.remove(first.id);
    close();
    const again = await openFinance(join(dir, "nested", "finance.sqlite"));
    ctx = { ...ctx, store: again.store };
    close = again.close;
    expect((await repos(ctx).categories.list()).length).toBe(n - 1);
  });

  it("resolves account and category names to ids", async () => {
    const { accounts, categories } = repos(ctx);
    const card = (await accounts.list())[0];
    const food = (await categories.list()).find((c) => c.name === "Продукти");
    const out = await resolveFinanceNames(
      ["finance", "tx", "add", "--amount", "120", "--category", "продукти", "--account=КАРТКА"],
      ctx,
    );
    expect(out).toEqual([
      "finance",
      "tx",
      "add",
      "--amount",
      "120",
      "--category-id",
      food?.id,
      "--account-id",
      card?.id,
    ]);
    const untouched = ["finance", "tx", "list", "--month", "2026-12"];
    expect(await resolveFinanceNames(untouched, ctx)).toBe(untouched);
  });

  it("explains unknown and ambiguous names", async () => {
    const bad = (argv: string[]) => resolveFinanceNames(["finance", ...argv], ctx);
    await expect(bad(["tx", "add", "--category", "Хліб"])).rejects.toThrow(
      /Unknown category "Хліб" for expense\. Options: .*Продукти \(expense\)/,
    );
    await expect(bad(["tx", "list", "--category", "Інше"])).rejects.toThrow(
      /matches several categories.*Pass --kind/,
    );
    expect(
      (await bad(["tx", "list", "--kind", "income", "--category", "Інше"])).includes(
        "--category-id",
      ),
    ).toBe(true);
    await expect(bad(["tx", "add", "--account", "Банка"])).rejects.toThrow(
      /Unknown account "Банка"\. Options: Картка/,
    );
    await expect(bad(["tx", "add", "--account", "Картка", "--account-id", "x"])).rejects.toThrow(
      FinanceCliError,
    );
  });
});
