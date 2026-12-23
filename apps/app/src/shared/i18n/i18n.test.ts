import { describe, expect, it } from "vitest";
import { en } from "./en";
import { translate } from "./translate";
import { uk } from "./uk";

type Tree = { [k: string]: unknown };

function leafKeys(node: unknown, prefix = ""): string[] {
  if (typeof node === "string") return [prefix];
  const obj = node as Tree;
  if ("other" in obj) return [prefix];
  return Object.entries(obj).flatMap(([k, v]) => leafKeys(v, prefix ? `${prefix}.${k}` : k));
}

describe("i18n dictionaries", () => {
  it("en has exactly the same keys as uk", () => {
    expect(leafKeys(en).sort()).toEqual(leafKeys(uk).sort());
  });

  it("uses the same {placeholders} in both languages", () => {
    const placeholders = (s: unknown) =>
      JSON.stringify(s)
        .match(/\{\w+\}/g)
        ?.sort()
        .filter((v, i, a) => a.indexOf(v) === i) ?? [];
    for (const key of leafKeys(uk)) {
      const get = (d: unknown) => key.split(".").reduce<unknown>((n, p) => (n as Tree)[p], d);
      expect(placeholders(get(en)), key).toEqual(placeholders(get(uk)));
    }
  });
});

describe("translate", () => {
  it("picks Ukrainian plural forms", () => {
    const k = "home.streak";
    expect(translate(uk, "uk", k, { count: 1 })).toBe("1 день поспіль");
    expect(translate(uk, "uk", k, { count: 3 })).toBe("3 дні поспіль");
    expect(translate(uk, "uk", k, { count: 14 })).toBe("14 днів поспіль");
    expect(translate(uk, "uk", k, { count: 21 })).toBe("21 день поспіль");
  });

  it("picks English plural forms", () => {
    expect(translate(en, "en", "home.streak", { count: 1 })).toBe("1 day in a row");
    expect(translate(en, "en", "home.streak", { count: 14 })).toBe("14 days in a row");
  });

  it("interpolates and formats numbers per locale", () => {
    expect(translate(en, "en", "goal.progress", { done: 1500, total: 2000 })).toBe(
      "1,500 / 2,000 min",
    );
    expect(translate(uk, "uk", "goal.progress", { done: 35, total: 45 })).toBe("35 / 45 хв");
  });

  it("returns the key for unknown entries", () => {
    expect(translate(uk, "uk", "nope.missing")).toBe("nope.missing");
  });
});
