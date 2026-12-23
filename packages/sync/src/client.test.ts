/** syncOnce з фільтром таблиць і без нього: сервер у пам'яті (LWW за rev, курсор = seq). */
import { createRepository, openStore, pendingCount, schema } from "@study/db";
import { createNodeExecutor } from "@study/db/testing";
import { describe, expect, it } from "vitest";
import type { SyncTransport } from "./client";
import { syncOnce } from "./client";
import type { SyncRequest, WireChangeDto } from "./protocol";

const KEY = "test-key";

function server() {
  let seq = 0;
  const rows = new Map<string, { seq: number; device: string; change: WireChangeDto }>();
  const transport: SyncTransport = {
    async send(raw) {
      const req = JSON.parse(JSON.stringify(raw)) as SyncRequest;
      if (req.apiKey !== KEY) return { ok: false, error: "unauthorized" };
      let accepted = 0;
      for (const change of req.changes) {
        const key = `${change.table}:${String(change.row.id)}`;
        const prev = rows.get(key);
        if (prev && String(prev.change.row.rev) >= String(change.row.rev)) continue;
        rows.set(key, { seq: ++seq, device: req.deviceId, change });
        accepted++;
      }
      const out = [...rows.values()]
        .filter((r) => r.seq > req.cursor && r.device !== req.deviceId)
        .sort((a, b) => a.seq - b.seq);
      return JSON.parse(
        JSON.stringify({
          ok: true,
          v: 1,
          cursor: Math.max(req.cursor, ...out.map((r) => r.seq), seq),
          changes: out.map((r) => r.change),
          hasMore: false,
          accepted,
        }),
      );
    },
  };
  return { transport, tables: () => [...rows.values()].map((r) => r.change.table).sort() };
}

async function device(kind: string) {
  let t = 1_750_000_000_000;
  const store = await openStore(createNodeExecutor(), { deviceKind: kind, now: () => (t += 1000) });
  return {
    store,
    words: createRepository(store, schema.vocabWord),
    accounts: createRepository(store, schema.finAccount),
  };
}

const FIN = ["fin_account", "fin_category", "fin_tx"] as const;

describe("syncOnce", () => {
  it("without a filter pushes and pulls every table (Study behaviour)", async () => {
    const srv = server();
    const a = await device("pc");
    const b = await device("android");
    await a.words.insert({ lemma: "look" });
    await a.accounts.insert({ name: "Card", kind: "card", currency: "UAH" });
    expect(await syncOnce(a.store, srv.transport, { apiKey: KEY })).toMatchObject({ pushed: 2 });
    expect(await pendingCount(a.store)).toBe(0);
    expect(await syncOnce(b.store, srv.transport, { apiKey: KEY })).toMatchObject({ pulled: 2 });
    expect(await b.words.list()).toHaveLength(1);
    expect(await b.accounts.list()).toHaveLength(1);
  });

  it("with a table filter pushes only those tables and keeps the rest queued", async () => {
    const srv = server();
    const fin = await device("pc");
    const w = await fin.words.insert({ lemma: "kept" });
    await fin.accounts.insert({ name: "Card", kind: "card", currency: "UAH" });
    const r = await syncOnce(fin.store, srv.transport, { apiKey: KEY, tables: FIN });
    expect(r.pushed).toBe(1);
    expect(srv.tables()).toEqual(["fin_account"]);
    // Зміна іншої таблиці лишилась у черзі й піде без фільтра.
    expect(await pendingCount(fin.store)).toBe(1);
    const all = await syncOnce(fin.store, srv.transport, { apiKey: KEY });
    expect(all.pushed).toBe(1);
    expect(srv.tables()).toEqual(["fin_account", "vocab_word"]);
    expect(w.lemma).toBe("kept");
  });

  it("with a table filter skips other tables from the server", async () => {
    const srv = server();
    const study = await device("android");
    await study.words.insert({ lemma: "word" });
    await study.accounts.insert({ name: "Cash", kind: "card", currency: "UAH" });
    await syncOnce(study.store, srv.transport, { apiKey: KEY });

    const fin = await device("pc");
    const r = await syncOnce(fin.store, srv.transport, {
      apiKey: KEY,
      tables: (t) => t.startsWith("fin_"),
    });
    expect(r.pulled).toBe(1);
    expect(await fin.words.list()).toHaveLength(0);
    expect((await fin.accounts.list()).map((x) => x.name)).toEqual(["Cash"]);
  });

  it("a table added to the filter is read from the start, once", async () => {
    const srv = server();
    const fin = await device("pc");
    await fin.accounts.insert({ name: "Card", kind: "card", currency: "UAH" });
    await fin.words.insert({ lemma: "old" });
    await syncOnce(fin.store, srv.transport, { apiKey: KEY });

    const ws = await device("android");
    const first = await syncOnce(ws.store, srv.transport, { apiKey: KEY, tables: ["vocab_word"] });
    expect(first.pulled).toBe(1);
    const [word] = await ws.words.list();
    await ws.words.update(word?.id as string, { lemma: "newer here" });
    // Оновлення застосунку: у фільтрі з'явилась fin_account, рядок якої вже минув курсор.
    const tables = ["vocab_word", "fin_account"] as const;
    await syncOnce(ws.store, srv.transport, { apiKey: KEY, tables });
    expect((await ws.accounts.list()).map((x) => x.name)).toEqual(["Card"]);
    // Повторне читання не затирає новішого локального.
    expect((await ws.words.list()).map((x) => x.lemma)).toEqual(["newer here"]);
    expect(await syncOnce(ws.store, srv.transport, { apiKey: KEY, tables })).toMatchObject({
      pulled: 0,
      pushed: 0,
    });
  });

  it("a table removed from the filter and added back is read again", async () => {
    const srv = server();
    const ws = await device("android");
    const both = { apiKey: KEY, tables: ["vocab_word", "fin_account"] as const };
    await syncOnce(ws.store, srv.transport, both);
    const fin = await device("pc");
    await fin.accounts.insert({ name: "Card", kind: "card", currency: "UAH" });
    await syncOnce(fin.store, srv.transport, { apiKey: KEY });
    await syncOnce(ws.store, srv.transport, { apiKey: KEY, tables: ["vocab_word"] });
    expect(await ws.accounts.list()).toHaveLength(0);
    await syncOnce(ws.store, srv.transport, both);
    expect(await ws.accounts.list()).toHaveLength(1);
  });

  it("a predicate cannot pick tables outside SYNCED_TABLES", async () => {
    const srv = server();
    const fin = await device("pc");
    await fin.accounts.insert({ name: "Card", kind: "card", currency: "UAH" });
    const r = await syncOnce(fin.store, srv.transport, { apiKey: KEY, tables: () => true });
    expect(r.pushed).toBe(1);
    expect(await pendingCount(fin.store)).toBe(0);
  });
});
