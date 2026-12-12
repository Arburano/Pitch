import { type Llm, MissingKey, QuotaExceeded } from "@study/providers";
import { MemoryFs, Vault } from "@study/vault";
import { beforeEach, describe, expect, it } from "vitest";
import { needsTranslation, translatePending } from "./translate";

class FakeLlm implements Llm {
  readonly model = "fake";
  calls = 0;
  constructor(private readonly fail?: Error) {}
  async generateJson() {
    this.calls++;
    if (this.fail) throw this.fail;
    return { title: "Заголовок", summary: "Опис", keyPoints: ["Пункт"], text: "Текст" };
  }
}

const prefs = { keep: ["uk", "en", "ru"], to: "uk" as const };
const body = "A sufficiently long text in some foreign language for the test.";

describe("translate", () => {
  let vault: Vault;
  const add = async (lang: string | undefined, projectId?: string) => {
    const r = await vault.createItem({ text: body, ...(projectId ? { projectId } : {}) });
    if (lang !== undefined)
      await vault.setStep(r.item.id, "enrich", "done", {
        changes: { ai: { title: "T", summary: "S", language: lang } },
      });
    return r.item.id;
  };
  const entry = async (id: string) => {
    const e = (await vault.listItems()).find((x) => x.item.id === id);
    if (!e) throw new Error("missing");
    return e;
  };

  beforeEach(() => {
    vault = new Vault(new MemoryFs(), "/Inbox", {
      deviceKind: "phone",
      clock: () => new Date("2026-12-06T10:00:00Z"),
    });
  });

  it("skips keep-languages and unknown language", async () => {
    const en = await add("en");
    const none = await add(undefined);
    expect(needsTranslation(await entry(en), null, prefs)).toBe(false);
    expect(needsTranslation(await entry(none), null, prefs)).toBe(false);
    const llm = new FakeLlm();
    expect(await translatePending({ vault, llm, prefs })).toEqual({ kind: "done", translated: 0 });
    expect(llm.calls).toBe(0);
  });

  it("translates, then skips same target, redoes on target change", async () => {
    const id = await add("de");
    const llm = new FakeLlm();
    expect((await translatePending({ vault, llm, prefs })).kind).toBe("done");
    const layer = (await vault.readItemLayer(id, "translation.json")) as Record<string, unknown>;
    expect(layer).toMatchObject({
      schemaVersion: 1,
      from: "de",
      to: "uk",
      title: "Заголовок",
      model: "fake",
    });
    await translatePending({ vault, llm, prefs });
    expect(llm.calls).toBe(1);
    await translatePending({ vault, llm, prefs: { ...prefs, to: "en" } });
    expect(llm.calls).toBe(2);
    expect(needsTranslation(await entry(id), layer, prefs)).toBe(false);
  });

  it("skips private topics", async () => {
    const p = await vault.createProject("Secret", { localOnly: true });
    await add("de", p.id);
    const llm = new FakeLlm();
    await translatePending({ vault, llm, prefs });
    expect(llm.calls).toBe(0);
  });

  it("stops on quota and on missing key", async () => {
    await add("de");
    await add("fr");
    const q = new FakeLlm(new QuotaExceeded("quota", new Date("2026-12-06T11:00:00Z")));
    const r = await translatePending({ vault, llm: q, prefs });
    expect(r.kind).toBe("waiting_quota");
    expect(q.calls).toBe(1);
    const k = new FakeLlm(new MissingKey("gemini"));
    expect((await translatePending({ vault, llm: k, prefs })).kind).toBe("needs_key");
    expect(k.calls).toBe(1);
  });
});
