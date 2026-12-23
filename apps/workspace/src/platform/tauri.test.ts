import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let failNext: string | null = null;

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: { query?: { sql: string }; queries?: unknown[] }) => {
    const sql = cmd === "db_execute" ? (args.query?.sql ?? "") : `batch(${args.queries?.length})`;
    calls.push(sql);
    if (failNext && sql === failNext) {
      failNext = null;
      throw "cannot start a transaction within a transaction";
    }
    return cmd === "db_execute" ? { rows: [] } : [];
  },
  isTauri: () => true,
}));

vi.mock("./tauriFs", () => ({ tauriNotesFs: {}, tauriModifiedAt: async () => null }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const { createNotesFolder, NOTES_PATH_KEY, tauriPlatform, tauriSecrets } = await import("./tauri");

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    map: m,
  };
}

describe("createNotesFolder", () => {
  const DEFAULT = "C:\\Users\\me\\Documents\\LifeOS\\Notes";
  const fake = (allowed: Set<string>) => {
    const seen: string[] = [];
    const invoke = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
      seen.push(cmd);
      if (cmd === "notes_default_dir") return DEFAULT as T;
      const p = String(args?.path);
      if (!allowed.has(p)) throw "No such file or directory";
      return p as T;
    };
    return { invoke, seen };
  };

  it("uses the default folder with forward slashes", async () => {
    const { invoke } = fake(new Set());
    const folder = createNotesFolder({ invoke, storage: memoryStorage(), pick: null });
    expect(await folder.path()).toBe("C:/Users/me/Documents/LifeOS/Notes");
    expect(folder.isDefault()).toBe(true);
  });

  it("re-allows the saved folder on start and falls back to the default when it is gone", async () => {
    const storage = memoryStorage();
    storage.setItem(NOTES_PATH_KEY, "/home/me/Vault");
    const ok = fake(new Set(["/home/me/Vault"]));
    const folder = createNotesFolder({ invoke: ok.invoke, storage, pick: null });
    expect(await folder.path()).toBe("/home/me/Vault");
    expect(folder.isDefault()).toBe(false);

    vi.spyOn(console, "warn").mockImplementation(() => {});
    const gone = fake(new Set());
    const later = createNotesFolder({ invoke: gone.invoke, storage, pick: null });
    expect(await later.path()).toBe("C:/Users/me/Documents/LifeOS/Notes");
    expect(later.isDefault()).toBe(true);
    // Вибір лишається: тека може повернутися (диск підключать).
    expect(storage.getItem(NOTES_PATH_KEY)).toBe("/home/me/Vault");
  });

  it("saves a chosen folder and returns to the default", async () => {
    const storage = memoryStorage();
    const { invoke } = fake(new Set(["/data/Obsidian"]));
    const folder = createNotesFolder({ invoke, storage, pick: null });
    await folder.path();
    expect(await folder.set("/data/Obsidian")).toBe("/data/Obsidian");
    expect(folder.isDefault()).toBe(false);
    expect(storage.getItem(NOTES_PATH_KEY)).toBe("/data/Obsidian");
    await expect(folder.set("/nope")).rejects.toBe("No such file or directory");
    expect(await folder.path()).toBe("/data/Obsidian");
    expect(await folder.set(null)).toBe("C:/Users/me/Documents/LifeOS/Notes");
    expect(folder.isDefault()).toBe(true);
    expect(storage.getItem(NOTES_PATH_KEY)).toBeNull();
  });
});

describe("tauriPlatform.openSql", () => {
  beforeEach(() => {
    calls.length = 0;
    failNext = null;
  });

  it("is writable and wraps transaction() in BEGIN IMMEDIATE … COMMIT", async () => {
    const platform = await tauriPlatform();
    expect(platform.mock).toBe(false);
    expect(platform.browserNotifications).toBe(false);
    expect(platform.secrets).toBe(tauriSecrets);
    const sql = await platform.openSql();
    expect(sql.readOnly).toBe(false);
    const out = await sql.transaction(async () => {
      await sql.executor.batch([{ sql: "INSERT 1", params: [], method: "run" }]);
      return 7;
    });
    expect(out).toBe(7);
    expect(calls).toEqual(["BEGIN IMMEDIATE", "batch(1)", "COMMIT"]);
  });

  it("rolls back a transaction left open by a previous page, then begins", async () => {
    const sql = await (await tauriPlatform()).openSql();
    failNext = "BEGIN IMMEDIATE";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await sql.transaction(async () => undefined);
    expect(calls).toEqual(["BEGIN IMMEDIATE", "ROLLBACK", "BEGIN IMMEDIATE", "COMMIT"]);
  });
});
