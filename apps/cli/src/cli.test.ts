import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const main = join(import.meta.dirname, "main.ts");
const tsx = join(import.meta.dirname, "..", "node_modules", ".bin", "tsx");

describe("life CLI", () => {
  let inbox: string;
  const life = (...args: string[]) =>
    execFileSync(tsx, [main, ...args], {
      env: {
        ...process.env,
        LIFE_INBOX: inbox,
        LIFE_FINANCE_DB: `${inbox}.sqlite`,
        LIFE_TZ: "Europe/Kyiv",
      },
      encoding: "utf8",
    });

  beforeAll(async () => {
    inbox = await mkdtemp(join(tmpdir(), "life_cli"));
  });
  afterAll(async () => {
    await rm(inbox, { recursive: true, force: true });
    await rm(`${inbox}.sqlite`, { force: true });
  });

  it("proposes, applies and lists through files", () => {
    expect(life("help")).toContain("inbox");
    const proposed = JSON.parse(
      life("inbox", "add", "--text", "https://example.com/plan", "--json"),
    );
    expect(proposed.status).toBe("proposed");
    expect(JSON.parse(life("inbox", "list", "--json"))).toEqual([]);

    life("proposals", "apply", proposed.proposal.id);
    const items = JSON.parse(life("inbox", "list", "--json"));
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe("https://example.com/plan");
  }, 30_000);

  it("queues a notification for the phone", async () => {
    const sent = JSON.parse(
      life("notify", "send", "--title", "Plan changed", "--link", "sport/plan", "--json"),
    );
    expect(sent).toMatchObject({ title: "Plan changed", delivered: false });
    const files = await readdir(join(inbox, "queue"));
    expect(files).toEqual([`${sent.id}.json`]);
  }, 30_000);

  it("writes the item where the Flutter app reads it", async () => {
    life("inbox", "add", "--text", "note from pc", "--yes");
    const years = await readdir(join(inbox, "items"));
    expect(years).toEqual([String(new Date().getUTCFullYear())]);
  }, 30_000);

  it("records and reads finance through its own database", () => {
    expect(life("help", "finance")).toContain("life finance tx add");
    const tx = JSON.parse(
      life(
        "finance",
        "tx",
        "add",
        "--amount",
        "120",
        "--kind",
        "expense",
        "--category",
        "Продукти",
        "--account",
        "Картка",
        "--occurred-at",
        "2026-12-10",
        "--yes",
        "--json",
      ),
    );
    expect(tx).toMatchObject({ amountMinor: 12000, currency: "UAH", title: "Продукти" });

    // Без --yes — лише пропозиція у файловому сховищі, нічого не записано.
    const proposed = JSON.parse(
      life(
        "finance",
        "tx",
        "add",
        "--amount",
        "5",
        "--category",
        "кафе",
        "--occurred-at",
        "2026-12-11",
        "--json",
      ),
    );
    expect(proposed.status).toBe("proposed");
    expect(proposed.proposal.input.categoryId).toEqual(expect.any(String));

    const list = JSON.parse(life("finance", "tx", "list", "--month", "2026-12", "--json"));
    expect(list.count).toBe(1);
    const summary = JSON.parse(life("finance", "summary", "month", "--month", "2026-12", "--json"));
    expect(summary.expenseMinor).toBe(12000);

    life("proposals", "apply", proposed.proposal.id);
    expect(JSON.parse(life("finance", "tx", "list", "--month", "2026-12", "--json")).count).toBe(2);

    const accounts = JSON.parse(life("finance", "account", "list", "--json"));
    expect(accounts[0]).toMatchObject({ name: "Картка" });
    expect(JSON.parse(life("finance", "category", "list", "--json")).length).toBeGreaterThan(0);
    expect(JSON.parse(life("finance", "settings", "get", "--json")).baseCurrency).toBe("UAH");
  }, 60_000);
});
