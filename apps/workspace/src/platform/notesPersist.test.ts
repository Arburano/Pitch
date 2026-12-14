import { describe, expect, it } from "vitest";
import {
  asSnapshot,
  createPersistedVault,
  type VaultSnapshot,
  type VaultSnapshotStore,
} from "./notesPersist";

function memoryStore(initial: VaultSnapshot | null = null) {
  const saves: VaultSnapshot[] = initial ? [initial] : [];
  const store: VaultSnapshotStore = {
    load: async () => saves.at(-1) ?? null,
    save: async (s) => {
      saves.push(s);
    },
  };
  return { store, saves };
}

const text = (b: Uint8Array | undefined) => (b ? new TextDecoder().decode(b) : undefined);

describe("createPersistedVault", () => {
  it("seeds an empty vault once and saves it right away", async () => {
    const m = memoryStore();
    let seeded = 0;
    await createPersistedVault(m.store, "/vault", {
      delayMs: 10_000,
      seed: async (fs) => {
        seeded++;
        await fs.seed("/vault/A/Note.md", "hello");
      },
    });
    expect(seeded).toBe(1);
    expect(m.saves).toHaveLength(1);
    expect(text(m.saves[0]?.files["/vault/A/Note.md"])).toBe("hello");

    // Наступний запуск читає знімок і не засіває вдруге.
    const again = await createPersistedVault(m.store, "/vault", {
      seed: async () => {
        seeded++;
      },
    });
    expect(seeded).toBe(1);
    expect(await again.fs.readText("/vault/A/Note.md")).toBe("hello");
  });

  it("debounces writes and flush() saves pending changes, empty folders included", async () => {
    const m = memoryStore();
    const v = await createPersistedVault(m.store, "/vault", { delayMs: 10_000 });
    await v.fs.mkdir("/vault/Empty");
    await v.fs.writeText("/vault/x.md", "x");
    await v.fs.rename("/vault/x.md", "/vault/y.md");
    expect(m.saves).toHaveLength(1);
    await v.flush();
    expect(m.saves).toHaveLength(2);
    const last = m.saves[1] as VaultSnapshot;
    expect(Object.keys(last.files)).toEqual(["/vault/y.md"]);
    expect(last.dirs).toContain("/vault/Empty");
    await v.flush();
    expect(m.saves).toHaveLength(2);
  });

  it("read-only never saves", async () => {
    const m = memoryStore({ version: 1, files: {}, dirs: ["/vault"] });
    const v = await createPersistedVault(m.store, "/vault", { readOnly: true });
    await v.fs.writeText("/vault/x.md", "x");
    await v.flush();
    expect(m.saves).toHaveLength(1);
  });

  it("a failed save stays dirty and is retried", async () => {
    let fail = true;
    const saves: VaultSnapshot[] = [];
    const store: VaultSnapshotStore = {
      load: async () => ({ version: 1, files: {}, dirs: ["/vault"] }),
      save: async (s) => {
        if (fail) throw new Error("quota");
        saves.push(s);
      },
    };
    const errors: unknown[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => errors.push(a);
    try {
      const v = await createPersistedVault(store, "/vault", { delayMs: 10_000 });
      await v.fs.writeText("/vault/x.md", "x");
      await v.flush();
      expect(errors).toHaveLength(1);
      fail = false;
      await v.flush();
      expect(saves).toHaveLength(1);
    } finally {
      console.error = orig;
    }
  });
});

describe("asSnapshot", () => {
  it("rejects foreign values instead of treating them as empty", () => {
    expect(() => asSnapshot("nope")).toThrow(/not readable/);
    expect(() => asSnapshot({ version: 1, files: { a: "x" }, dirs: [] })).toThrow();
    const ok = { version: 1, files: {}, dirs: ["/vault"] };
    expect(asSnapshot(ok)).toBe(ok);
  });
});
