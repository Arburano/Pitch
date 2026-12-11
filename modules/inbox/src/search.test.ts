import { readFileSync } from "node:fs";
import { Item, ItemEntry } from "@study/vault";
import { describe, expect, it } from "vitest";
import { findItems, passagesFor, tokenize } from "./search";

interface FxEntry {
  id: string;
  createdAt: string;
  kind: string;
  text: string;
  userNote: string | null;
}
interface FxCase {
  fn: "findItems" | "passagesFor" | "tokenize";
  query?: string;
  question?: string;
  limit?: number;
  input?: string;
  expectIds?: string[];
  expect?: unknown;
  origin: string;
}
const fx = JSON.parse(
  readFileSync(new URL("../../../docs/port/fixtures/search.json", import.meta.url), "utf8"),
) as { entries: FxEntry[]; cases: FxCase[] };

const entries = fx.entries.map(
  (e) =>
    new ItemEntry(
      new Item(
        { id: e.id, createdAt: e.createdAt, kind: e.kind, userNote: e.userNote ?? undefined },
        `/x/${e.id}`,
      ),
      e.text,
    ),
);

describe("search parity", () => {
  fx.cases.forEach((c, n) => {
    it(`${n} ${c.fn} (${c.origin.slice(0, 30)})`, () => {
      if (c.fn === "tokenize") {
        expect(tokenize(c.input ?? "")).toEqual(c.expect);
      } else if (c.fn === "findItems") {
        expect(findItems(entries, c.query ?? "").map((e) => e.item.id)).toEqual(c.expectIds);
      } else {
        const r = passagesFor(entries, c.question ?? "", c.limit).map((p) => ({
          id: p.entry.item.id,
          text: p.text,
        }));
        expect(r).toEqual(c.expect);
      }
    });
  });

  it("respects limit and clips long passages", () => {
    expect(passagesFor(entries, "beets auction", 1)).toHaveLength(1);
    const long = new ItemEntry(
      new Item({ id: "l", createdAt: "2026-01-01T00:00:00Z" }, "/x"),
      `zebra ${"w".repeat(600)}`,
    );
    const t = passagesFor([long], "zebra")[0]?.text ?? "";
    expect(t.length).toBe(421);
    expect(t.endsWith("…")).toBe(true);
  });
});
