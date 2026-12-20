import { MemoryFs } from "@study/vault";
import { describe, expect, it } from "vitest";
import { cleanupMigrated, migrateNotes } from "./notesMigrate";
import { createSafFs, relOf, SAF_NOTES_ROOT } from "./safFs";
import { createSharedFolder, MIGRATION_KEY, SHARED_TREE_KEY } from "./tauri";

const NOW = new Date("2026-12-20T10:00:00Z");

/** Плагін `lifeos-files` поверх `MemoryFs`: тека = `/tree`, шляхи відносні. */
function fakePlugin(opts: { granted?: string[]; pick?: string | null } = {}) {
  const disk = new MemoryFs();
  const granted = new Set(opts.granted ?? []);
  const calls: string[] = [];
  const abs = (rel: unknown) => `/tree${rel ? `/${rel}` : ""}`;
  const invoke = async <T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> => {
    const name = cmd.replace("plugin:lifeos-files|", "");
    calls.push(name);
    const ok = (v?: unknown) => v as T;
    if (name === "status") {
      return ok({
        supported: true,
        trees: [...granted].map((uri) => ({ uri, name: "Documents/LifeOS" })),
      });
    }
    if (name === "pick") {
      if (!opts.pick) return ok({ tree: null });
      granted.add(opts.pick);
      return ok({ tree: { uri: opts.pick, name: "Documents/LifeOS" } });
    }
    if (name === "release") {
      granted.delete(String(args.uri));
      return ok();
    }
    if (!granted.has(String(args.tree))) throw new Error("No access to this folder");
    const p = abs(args.path);
    switch (name) {
      case "read":
        return ok({ text: await disk.readText(p) });
      case "write":
        await disk.mkdir(p.slice(0, p.lastIndexOf("/")));
        await disk.writeText(p, String(args.text));
        return ok();
      case "mkdir":
        await disk.mkdir(p);
        return ok();
      case "remove":
        await disk.remove(p, { recursive: Boolean(args.recursive) });
        return ok();
      case "rename": {
        const to = abs(args.to);
        if (await disk.exists(to)) throw new Error("Already exists");
        await disk.rename(abs(args.from), to);
        return ok();
      }
      case "list":
        return ok({
          entries: (await disk.list(p)).map((e) => ({ ...e, mtime: 1, size: 0 })),
        });
      case "stat":
        return ok({ exists: await disk.exists(p), isDir: false, mtime: 1234, size: 3 });
    }
    throw new Error(`unknown ${name}`);
  };
  return { disk, invoke, calls, granted };
}

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  };
}

describe("safFs", () => {
  it("maps the virtual root to paths relative to the tree", async () => {
    expect(relOf("/LifeOS")).toBe("");
    expect(relOf("/LifeOS/Notes/a.md")).toBe("Notes/a.md");
    expect(() => relOf("/data/a.md")).toThrow(/outside/);
    const p = fakePlugin({ granted: ["content://t"] });
    const fs = createSafFs(p.invoke, "content://t");
    await fs.mkdir(`${SAF_NOTES_ROOT}/Вхідні`);
    await fs.writeText(`${SAF_NOTES_ROOT}/Вхідні/.a.tmp`, "x");
    await fs.rename(`${SAF_NOTES_ROOT}/Вхідні/.a.tmp`, `${SAF_NOTES_ROOT}/Вхідні/A.md`);
    expect(await fs.readText(`${SAF_NOTES_ROOT}/Вхідні/A.md`)).toBe("x");
    expect(await fs.list(`${SAF_NOTES_ROOT}/Вхідні`)).toEqual([{ name: "A.md", isDir: false }]);
    expect(await fs.modifiedAt(`${SAF_NOTES_ROOT}/Вхідні/A.md`)).toBe(1234);
    expect(await fs.modifiedAt(`${SAF_NOTES_ROOT}/Вхідні/B.md`)).toBeNull();
    await expect(fs.readBytes("/LifeOS/x")).rejects.toThrow(/not available/);
  });
});

describe("migrateNotes", () => {
  it("copies once, verifies, never overwrites and cleans up only exact copies", async () => {
    const from = new MemoryFs();
    await from.seed("/priv/Notes/A.md", "a");
    await from.seed("/priv/Notes/F/B.md", "b");
    await from.seed("/priv/Notes/F/C.md", "phone");
    await from.seed("/priv/Notes/.trash/D.md", "d");
    await from.seed("/priv/Notes/F/.x.md.123.tmp", "tmp");
    await from.seed("/priv/Notes/img.png", "bin");
    const to = new MemoryFs();
    await to.seed("/shared/Notes/F/B.md", "b");
    await to.seed("/shared/Notes/F/C.md", "pc");
    const r = await migrateNotes(
      { fs: from, root: "/priv/Notes" },
      { fs: to, root: "/shared/Notes" },
      { now: NOW, conflictSuffix: "з телефона" },
    );
    expect(r).toMatchObject({
      copied: 3,
      same: 1,
      conflicts: ["F/C (з телефона).md"],
      failed: [],
      skipped: ["img.png"],
    });
    expect(await to.readText("/shared/Notes/F/C.md")).toBe("pc");
    expect(await to.readText("/shared/Notes/F/C (з телефона).md")).toBe("phone");
    expect(await to.readText("/shared/Notes/.trash/D.md")).toBe("d");
    // Стара копія ціла, доки не підтверджено.
    expect(await from.readText("/priv/Notes/A.md")).toBe("a");
    // Після перенесення нотатку змінили в старій теці — вона лишається.
    await from.writeText("/priv/Notes/A.md", "changed");
    const c = await cleanupMigrated(
      { fs: from, root: "/priv/Notes" },
      { fs: to, root: "/shared/Notes" },
      r.conflicts,
    );
    expect(c).toEqual({ removed: 3, kept: ["A.md"] });
    expect(await from.exists("/priv/Notes/img.png")).toBe(true);
  });
});

describe("createSharedFolder", () => {
  it("picks a tree, migrates private notes and remembers the grant", async () => {
    const p = fakePlugin({ pick: "content://lifeos" });
    const priv = new MemoryFs();
    await priv.seed("/data/Notes/Вхідні/Ідея.md", "ідея");
    const storage = memoryStorage();
    const shared = createSharedFolder({
      invoke: p.invoke,
      storage,
      privateRoot: async () => "/data/Notes",
      privateFs: priv,
      now: () => NOW,
      conflictSuffix: "з телефона",
    });
    expect(await shared.current()).toBeNull();
    expect(shared.lost()).toBe(false);
    const out = await shared.choose();
    expect(out?.tree.uri).toBe("content://lifeos");
    expect(out?.report.copied).toBe(1);
    expect(storage.getItem(SHARED_TREE_KEY)).toBe("content://lifeos");
    expect(await p.disk.readText("/tree/Notes/Вхідні/Ідея.md")).toBe("ідея");
    expect(shared.migration()?.copied).toBe(1);
    expect(await shared.cleanup()).toEqual({ removed: 1, kept: [] });
    expect(storage.getItem(MIGRATION_KEY)).toBeNull();
    expect(await priv.exists("/data/Notes/Вхідні/Ідея.md")).toBe(false);
  });

  it("reports a lost grant and keeps the saved choice", async () => {
    const p = fakePlugin();
    const storage = memoryStorage();
    storage.setItem(SHARED_TREE_KEY, "content://gone");
    const shared = createSharedFolder({
      invoke: p.invoke,
      storage,
      privateRoot: async () => "/data/Notes",
      privateFs: new MemoryFs(),
      now: () => NOW,
      conflictSuffix: "x",
    });
    expect(await shared.current()).toBeNull();
    expect(shared.lost()).toBe(true);
    // Скасований вибір нічого не змінює.
    expect(await shared.choose()).toBeNull();
    expect(storage.getItem(SHARED_TREE_KEY)).toBe("content://gone");
  });
});
