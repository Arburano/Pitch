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
      env: { ...process.env, LIFE_INBOX: inbox },
      encoding: "utf8",
    });

  beforeAll(async () => {
    inbox = await mkdtemp(join(tmpdir(), "life_cli"));
  });
  afterAll(() => rm(inbox, { recursive: true, force: true }));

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
});
