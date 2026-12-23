import { createRepository, getMeta, openStore, pendingCount, schema } from "@study/db";
import { createDemoConnector, DEMO_SYNC_KEY } from "@study/sync/demo";
import initSqlJs from "sql.js";
import { describe, expect, it, vi } from "vitest";
import { syncWhen } from "../features/settings/text";
import type { SecretsHost } from "../platform";
import { memorySecrets } from "../platform/memorySecrets";
import { createPersistedSql } from "../platform/sqlPersist";
import { createSyncController, isValidSyncUrl, SYNC_URL_META } from "./sync";

const URL = "https://script.google.com/macros/s/abc123/exec";

/** sql.js у пам'яті (як браузерне демо), без збереження. */
async function executor() {
  const SQL = await initSqlJs();
  const none = { load: async () => null, save: async () => {} };
  return createPersistedSql(new SQL.Database(), none, { delayMs: 60_000 }).executor;
}

async function device(
  kind: string,
  transport = createDemoConnector({ delayMs: 0 }),
  secrets = memorySecrets(),
) {
  const store = await openStore(await executor(), { deviceKind: kind });
  const sync = createSyncController({ store, secrets, transport });
  await sync.load();
  return { store, sync, secrets, transport };
}

describe("isValidSyncUrl", () => {
  it("accepts only Apps Script web apps", () => {
    expect(isValidSyncUrl(URL)).toBe(true);
    expect(isValidSyncUrl("http://script.google.com/macros/s/a/exec")).toBe(false);
    expect(isValidSyncUrl("https://example.com/macros/s/a/exec")).toBe(false);
    expect(isValidSyncUrl("https://script.google.com/macros/s/a/dev")).toBe(false);
    expect(isValidSyncUrl("nonsense")).toBe(false);
  });
});

describe("sync controller", () => {
  it("does nothing until configured, then syncs only fin_* tables", async () => {
    const a = await device("pc");
    expect(await a.sync.syncNow()).toBeNull();
    await createRepository(a.store, schema.finAccount).insert({
      name: "Card",
      kind: "card",
      currency: "UAH",
    });
    await createRepository(a.store, schema.vocabWord).insert({ lemma: "not finance" });

    await a.sync.configure(URL, DEMO_SYNC_KEY);
    // Адреса — у local_meta, ключ — лише в сховищі секретів.
    expect(await getMeta(a.store.db, SYNC_URL_META)).toBe(URL);
    expect(await a.secrets.get("gas.key")).toBe(DEMO_SYNC_KEY);
    const r = await a.sync.syncNow();
    expect(r).toMatchObject({ pushed: 1 });
    expect(a.sync.getState()).toMatchObject({ error: null, pending: 1, syncing: false });
    expect(a.sync.getState().lastSyncAt).not.toBeNull();

    // Другий пристрій з тим самим конектором отримує рахунок і викликає onPulled.
    const b = await device("android", a.transport);
    await b.sync.configure(URL, DEMO_SYNC_KEY);
    const pulled = vi.fn();
    b.sync.onPulled(pulled);
    expect(await b.sync.syncNow()).toMatchObject({ pulled: 1 });
    expect(pulled).toHaveBeenCalledOnce();
    expect(await pendingCount(b.store)).toBe(0);
  });

  it("keeps the error kind in state instead of throwing", async () => {
    const a = await device("pc");
    await a.sync.configure(URL, "wrong-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await a.sync.syncNow()).toBeNull();
    expect(a.sync.getState()).toMatchObject({ error: "unauthorized", syncing: false });
    await a.sync.configure(URL, DEMO_SYNC_KEY);
    expect(a.sync.getState().error).toBeNull();
    expect(await a.sync.syncNow()).not.toBeNull();
  });

  it("falls back to an in-memory key when the keychain fails, and disconnects", async () => {
    const broken: SecretsHost = {
      get: async () => {
        throw new Error("secret store: no system keychain on this platform");
      },
      set: async () => {
        throw new Error("secret store: no system keychain on this platform");
      },
    };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const a = await device("pc", createDemoConnector({ delayMs: 0 }), broken);
    await a.sync.configure(URL, DEMO_SYNC_KEY);
    expect(a.sync.getState()).toMatchObject({ hasKey: true, keyInMemory: true });
    expect(await a.sync.syncNow()).not.toBeNull();
    await a.sync.disconnect();
    expect(a.sync.getState()).toMatchObject({ url: "", hasKey: false, keyInMemory: false });
    expect(await a.sync.syncNow()).toBeNull();
  });

  it("rejects a bad address and never syncs read-only", async () => {
    const store = await openStore(await executor(), { deviceKind: "web" });
    const secrets = memorySecrets();
    const sync = createSyncController({
      store,
      secrets,
      transport: createDemoConnector({ delayMs: 0 }),
      readOnly: true,
    });
    await expect(sync.configure("https://example.com", "k")).rejects.toThrow();
    await sync.configure(URL, DEMO_SYNC_KEY);
    expect(await sync.syncNow()).toBeNull();
  });
});

describe("syncWhen", () => {
  const t = (key: string, p?: Record<string, string | number>) =>
    p ? `${key}:${Object.values(p).join(",")}` : key;
  it("says never, just now, today at HH:MM, or a date", () => {
    const now = Date.parse("2026-12-15T12:00:00");
    expect(syncWhen(t as never, "uk", null, now)).toBe("sync.never");
    expect(syncWhen(t as never, "uk", now - 10_000, now)).toBe("sync.justNow");
    expect(syncWhen(t as never, "uk", now - 3_600_000, now)).toBe("sync.today:11:00");
    expect(syncWhen(t as never, "en", now - 3 * 86_400_000, now)).toMatch(/12 Dec/);
  });
});
