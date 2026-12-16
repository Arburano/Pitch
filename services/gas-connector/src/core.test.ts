import { describe, expect, it } from "vitest";
import { APPEND_ONLY, bumpRev, handleSync, keysEqual, markEdited, type ServerState } from "./core";

const KEY = "k".repeat(32);
const rev = (ms: number, dev = "pc-1", c = 0) =>
  `${String(ms).padStart(13, "0")}-${c.toString(16).padStart(4, "0")}-${dev}`;
const word = (id: string, r: string, extra: Record<string, unknown> = {}) => ({
  table: "vocab_word",
  row: {
    id,
    rev: r,
    device_id: r.split("-").slice(2).join("-"),
    lemma: "run",
    is_deleted: false,
    ...extra,
  },
});
const req = (deviceId: string, cursor: number, changes: unknown[] = []) => ({
  v: 1,
  apiKey: KEY,
  deviceId,
  cursor,
  changes,
});
const empty = (): ServerState => ({ seq: 0, tables: new Map() });

describe("handleSync", () => {
  it("rejects wrong key, version and malformed bodies", () => {
    const s = empty();
    expect(handleSync(s, { ...req("pc-1", 0), apiKey: "nope" }, KEY)).toMatchObject({
      ok: false,
      error: "unauthorized",
    });
    expect(handleSync(s, { ...req("pc-1", 0), v: 2 }, KEY)).toMatchObject({ error: "version" });
    expect(handleSync(s, null, KEY)).toMatchObject({ error: "bad_request" });
    expect(handleSync(s, { ...req("pc-1", -1) }, KEY)).toMatchObject({ error: "bad_request" });
    expect(handleSync(s, req("pc-1", 0, [{ table: "x", row: [] }]), KEY)).toMatchObject({
      error: "bad_request",
    });
  });

  it("stores rows as text, assigns server_seq and hides own changes on pull", () => {
    const s = empty();
    const res = handleSync(s, req("pc-1", 0, [word("a", rev(1), { freq_rank: 12 })]), KEY);
    expect(res).toMatchObject({ ok: true, accepted: 1, changes: [], cursor: 1, hasMore: false });
    const t = s.tables.get("vocab_word");
    expect(t?.headers).toContain("server_seq");
    expect(t?.rows[0]).toContain("12");
    expect(t?.rows[0]).toContain("false");

    const other = handleSync(s, req("android-2", 0), KEY);
    expect(other).toMatchObject({ ok: true, cursor: 1 });
    if (!other.ok) throw new Error();
    expect(other.changes).toEqual([
      {
        table: "vocab_word",
        row: {
          id: "a",
          rev: rev(1),
          device_id: "pc-1",
          lemma: "run",
          is_deleted: "false",
          freq_rank: "12",
        },
      },
    ]);
  });

  it("last write wins by rev; append-only never overwrites", () => {
    const s = empty();
    handleSync(s, req("pc-1", 0, [word("a", rev(5))]), KEY);
    const older = handleSync(
      s,
      req("android-2", 0, [word("a", rev(4, "android-2"), { lemma: "old" })]),
      KEY,
    );
    expect(older).toMatchObject({ accepted: 0 });
    const newer = handleSync(
      s,
      req("android-2", 0, [word("a", rev(6, "android-2"), { lemma: "new" })]),
      KEY,
    );
    expect(newer).toMatchObject({ accepted: 1 });
    expect(s.tables.get("vocab_word")?.rows).toHaveLength(1);

    const log = { table: "activity_log", row: { id: "l1", rev: rev(1), minutes: 5 } };
    handleSync(s, req("pc-1", 0, [log]), KEY);
    const again = handleSync(
      s,
      req("pc-1", 0, [{ ...log, row: { ...log.row, rev: rev(9), minutes: 99 } }]),
      KEY,
    );
    expect(again).toMatchObject({ accepted: 0 });
  });

  it("sport: sp_body_metric is append-only, sp_set stays last-write-wins", () => {
    expect(APPEND_ONLY.has("sp_body_metric")).toBe(true);
    expect(APPEND_ONLY.has("sp_set")).toBe(false);
    const s = empty();
    const metric = {
      table: "sp_body_metric",
      row: { id: "m1", rev: rev(1), kind: "weight", value_int: "82400" },
    };
    handleSync(s, req("pc-1", 0, [metric]), KEY);
    const again = handleSync(
      s,
      req("pc-1", 0, [{ ...metric, row: { ...metric.row, rev: rev(9), value_int: "1" } }]),
      KEY,
    );
    expect(again).toMatchObject({ accepted: 0 });

    const set = { table: "sp_set", row: { id: "s1", rev: rev(1), load_g: "102058" } };
    handleSync(s, req("pc-1", 0, [set]), KEY);
    const fixed = handleSync(
      s,
      req("pc-1", 0, [{ ...set, row: { ...set.row, rev: rev(2), load_g: "100000" } }]),
      KEY,
    );
    expect(fixed).toMatchObject({ accepted: 1 });
    expect(s.tables.get("sp_set")?.rows).toHaveLength(1);
  });

  it("adds columns from a newer client without losing old data", () => {
    const s = empty();
    handleSync(s, req("pc-1", 0, [word("a", rev(1))]), KEY);
    handleSync(s, req("pc-1", 0, [word("b", rev(2), { cefr: "B2" })]), KEY);
    const t = s.tables.get("vocab_word");
    expect(t?.headers).toContain("cefr");
    expect(t?.rows.every((r) => r.length === t.headers.length)).toBe(true);
  });

  it("ignores invalid table names, ids and revs", () => {
    const s = empty();
    const res = handleSync(
      s,
      req("pc-1", 0, [
        { table: "Bad-Name", row: { id: "a", rev: rev(1) } },
        { table: "vocab_word", row: { id: "", rev: rev(1) } },
        { table: "vocab_word", row: { id: "a", rev: "nope" } },
        { table: "vocab_word", row: { id: "a", rev: rev(1), "bad col": 1 } },
      ]),
      KEY,
    );
    expect(res).toMatchObject({ ok: true, accepted: 0 });
    expect(s.tables.size).toBe(0);
  });

  it("pages large pulls", () => {
    const s = empty();
    const changes = Array.from({ length: 1000 }, (_, i) => word(`w${i}`, rev(i + 1)));
    handleSync(s, req("pc-1", 0, changes), KEY);
    handleSync(s, req("pc-1", 0, [word("last", rev(5000))]), KEY);
    const p1 = handleSync(s, req("android-2", 0), KEY);
    expect(p1).toMatchObject({ hasMore: true, cursor: 1000 });
    const p2 = handleSync(s, req("android-2", 1000), KEY);
    expect(p2).toMatchObject({ hasMore: false, cursor: 1001 });
    if (p2.ok) expect(p2.changes).toHaveLength(1);
  });
});

describe("manual edits in the sheet", () => {
  it("bumpRev is always newer", () => {
    expect(bumpRev(rev(1000), 2000)).toBe(rev(2000, "sheet"));
    expect(bumpRev(rev(3000, "pc-1", 4), 2000)).toBe(rev(3000, "sheet", 5));
    expect(bumpRev("", 2000)).toBe(rev(2000, "sheet"));
    expect(bumpRev(rev(3000), 2000) > rev(3000)).toBe(true);
  });

  it("markEdited makes the row visible to every device", () => {
    const s = empty();
    handleSync(s, req("pc-1", 0, [word("a", rev(1))]), KEY);
    const t = s.tables.get("vocab_word");
    if (!t) throw new Error();
    markEdited(s, t, [0, 5], 10_000);
    const res = handleSync(s, req("pc-1", 1), KEY);
    expect(res).toMatchObject({ ok: true, cursor: 2 });
    if (res.ok)
      expect(res.changes[0]?.row).toMatchObject({ device_id: "sheet", rev: rev(10_000, "sheet") });
  });
});

it("keysEqual", () => {
  expect(keysEqual("abc", "abc")).toBe(true);
  expect(keysEqual("abc", "abd")).toBe(false);
  expect(keysEqual("", "")).toBe(false);
});
