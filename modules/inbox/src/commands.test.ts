import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Registry } from "@study/commands";
import { type BackupPolicy, DEFAULT_BACKUP_POLICY, Vault } from "@study/vault";
import { nodeBackupIo, nodeFs } from "@study/vault/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type InboxCtx, type ItemSummary, inboxCommands, parseSince } from "./commands";
import { emptyNewsCache, type NewsCache } from "./news";

describe("inbox commands", () => {
  let root: string;
  let ctx: InboxCtx;
  let registry: Registry<InboxCtx>;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "inbox_cmd"));
    ctx = { vault: new Vault(nodeFs, root, { deviceKind: "pc" }) };
    registry = new Registry(inboxCommands);
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const user = (id: string, input: unknown) => registry.invoke(id, input, ctx, { caller: "user" });

  it("adds, lists, finds and shows items", async () => {
    const added = await user("inbox.add", {
      text: "https://example.com/solar-charger",
      note: "for sport?",
    });
    expect(added).toMatchObject({
      status: "done",
      output: { result: "created", item: { kind: "link" } },
    });
    await user("inbox.add", { text: "idea: weekly budget review" });

    const listed = await user("inbox.list", { since: "today" });
    const items = (listed as { output: ItemSummary[] }).output;
    expect(items).toHaveLength(2);
    expect(items[1]?.title).toBe("example.com — solar charger");
    expect(items[1]?.pending).toContain("fetch");

    const found = (await user("inbox.list", { query: "budget" })) as { output: ItemSummary[] };
    expect(found.output.map((i) => i.title)).toEqual([null]);

    const shown = await user("inbox.show", { id: items[1]?.id });
    expect(shown).toMatchObject({
      output: { note: "for sport?", text: "https://example.com/solar-charger" },
    });
  });

  it("lets the agent only propose a delete", async () => {
    const added = (await user("inbox.add", { text: "temp" })) as { output: { item: ItemSummary } };
    const id = added.output.item.id;
    const r = await registry.invoke("inbox.delete", { id }, ctx, { caller: "agent" });
    expect(r.status).toBe("proposed");
    expect(await ctx.vault.readItem(id)).not.toBeNull();
    expect((await ctx.vault.readItem(id))?.deleted).toBe(false);
  });

  it("moves items through the trash and empties it", async () => {
    const add = async (text: string) =>
      ((await user("inbox.add", { text })) as { output: { item: ItemSummary } }).output.item.id;
    const a = await add("first");
    const b = await add("second");
    await user("inbox.delete", { id: a });
    await user("inbox.delete", { id: b });
    const listed = (await user("inbox.trash.list", {})) as {
      output: (ItemSummary & { deletedAt: string })[];
    };
    expect(listed.output.map((i) => i.id).sort()).toEqual([a, b].sort());
    expect(listed.output[0]?.deletedAt).toMatch(/^\d{4}-/);

    await user("inbox.trash.restore", { id: a });
    expect(await user("inbox.trash.empty", { olderThanDays: 1 })).toMatchObject({
      output: { removed: 0 },
    });
    expect(await user("inbox.trash.empty", {})).toMatchObject({ output: { removed: 1 } });
    expect((await ctx.vault.listTrash()).length).toBe(0);
    const agent = await registry.invoke("inbox.trash.empty", {}, ctx, { caller: "agent" });
    expect(agent.status).toBe("proposed");
  });

  it("backs up to a zip and restores what is missing", async () => {
    const withFs: InboxCtx = { ...ctx, fs: nodeFs };
    const run = (id: string, input: unknown) =>
      registry.invoke(id, input, withFs, { caller: "user" });
    const added = (await run("inbox.add", { text: "keep this" })) as {
      output: { item: ItemSummary };
    };
    const zip = join(root, "..", `${root.split("/").pop()}.zip`);
    try {
      await run("inbox.backup", { path: zip });
      await run("inbox.delete", { id: added.output.item.id });
      await run("inbox.trash.empty", {});
      expect(await run("inbox.restore", { path: zip })).toMatchObject({ output: { restored: 1 } });
      expect(await run("inbox.restore", { path: zip })).toMatchObject({ output: { restored: 0 } });
      await expect(user("inbox.backup", { path: zip })).rejects.toThrow(/not available/);
    } finally {
      await rm(zip, { force: true });
    }
  });

  it("--auto backs up into the policy folder only when due, rotates and records the time", async () => {
    const folder = await mkdtemp(join(tmpdir(), "inbox_backups"));
    try {
      await mkdir(folder, { recursive: true });
      for (const old of ["share-archive-20200101-0000.zip", "share-archive-20200102-0000.zip"])
        await writeFile(join(folder, old), "old");
      await writeFile(join(folder, "notes.txt"), "mine");
      let policy: BackupPolicy = { ...DEFAULT_BACKUP_POLICY, folder, keep: 1 };
      const withBackup: InboxCtx = {
        ...ctx,
        fs: nodeFs,
        backup: {
          io: nodeBackupIo,
          defaultFolder: "/nowhere",
          loadPolicy: async () => policy,
          savePolicy: async (p) => {
            policy = p;
          },
        },
      };
      const run = (input: unknown) =>
        registry.invoke("inbox.backup", input, withBackup, { caller: "user" });
      await registry.invoke("inbox.add", { text: "keep this" }, withBackup, { caller: "user" });

      expect(await run({ auto: true })).toMatchObject({ output: { skipped: /off/ } });
      policy = { ...policy, auto: true };
      const first = (await run({ auto: true })) as {
        output: { path: string; rotated: string[] };
      };
      expect(first.output.path.startsWith(folder)).toBe(true);
      expect(first.output.rotated).toEqual([
        "share-archive-20200101-0000.zip",
        "share-archive-20200102-0000.zip",
      ]);
      expect(policy.lastBackupAt).toBeDefined();
      expect((await readdir(folder)).sort()).toEqual(
        ["notes.txt", first.output.path.split("/").pop()].sort(),
      );
      expect(await run({ auto: true })).toMatchObject({ output: { skipped: "not due yet" } });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("manages topics", async () => {
    await user("inbox.topic.add", { name: "Спорт", localOnly: true });
    expect(await user("inbox.topic.list", {})).toMatchObject({
      output: [{ id: "sport", name: "Спорт", localOnly: true }],
    });
  });

  it("parses --since", () => {
    const now = new Date("2026-12-11T15:00:00Z");
    expect(parseSince("24h", now).toISOString()).toBe("2026-12-10T15:00:00.000Z");
    expect(parseSince("7d", now).toISOString()).toBe("2026-12-04T15:00:00.000Z");
    expect(() => parseSince("soon", now)).toThrow(/Bad --since/);
  });
});

describe("inbox search commands", () => {
  it("finds newest first and returns passages", async () => {
    const root = await mkdtemp(join(tmpdir(), "inbox_search"));
    try {
      let t = Date.parse("2026-12-01T10:00:00Z");
      const clock = () => {
        t += 60_000;
        return new Date(t);
      };
      const ctx: InboxCtx = { vault: new Vault(nodeFs, root, { deviceKind: "pc", clock }) };
      const registry = new Registry(inboxCommands);
      await registry.invoke("inbox.add", { text: "beets soup recipe" }, ctx, { caller: "user" });
      await registry.invoke("inbox.add", { text: "beets salad" }, ctx, { caller: "user" });
      const r = (await registry.invoke("inbox.search", { query: "beets" }, ctx, {
        caller: "agent",
      })) as { status: string; output: ItemSummary[] };
      expect(r.status).toBe("done");
      expect(r.output).toHaveLength(2);
      const [first, second] = r.output.map((i) => i.createdAt);
      expect(String(first) > String(second)).toBe(true);
      const p = (await registry.invoke("inbox.ask.passages", { question: "beets?" }, ctx, {
        caller: "agent",
      })) as { output: { text: string }[] };
      expect(p.output).toHaveLength(2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("inbox research commands", () => {
  const llmFor = (answers: Record<string, unknown>[]) => {
    const prompts: string[] = [];
    const llm = {
      model: "fake",
      async generateJson(req: { prompt: string }) {
        prompts.push(req.prompt);
        const a = answers.shift();
        if (!a) throw new Error("no more answers");
        return a;
      },
    };
    return { llm, prompts };
  };
  const search = {
    id: "fake",
    async search(q: string) {
      return [{ title: `About ${q}`, url: `https://w/${q}`, source: "wikipedia", snippet: "x" }];
    },
  };

  it("researches with archive passages and refuses without setup", async () => {
    const root = await mkdtemp(join(tmpdir(), "inbox_research"));
    try {
      const vault = new Vault(nodeFs, root, { deviceKind: "pc" });
      const registry = new Registry(inboxCommands);
      const run = (id: string, input: unknown, ctx: InboxCtx) =>
        registry.invoke(id, input, ctx, { caller: "agent" });
      await vault.createItem({ text: "beets soup recipe" });

      await expect(run("inbox.research", { question: "beets" }, { vault })).rejects.toThrow(
        /LIFE_GEMINI_KEY/,
      );

      const { llm, prompts } = llmFor([
        { queries: [{ query: "beets", language: "en" }], gaps: [] },
        { known: "soup", findings: [{ text: "new", sources: [1] }], gaps: [] },
      ]);
      const r = (await run(
        "inbox.research",
        { question: "beets" },
        { vault, research: () => ({ llm, searches: [search] }) },
      )) as { output: { findings: unknown[]; archive: unknown[] } };
      expect(r.output.findings).toHaveLength(1);
      expect(r.output.archive).toHaveLength(1);
      expect(prompts[0]).toContain("beets soup recipe");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("fact-checks text and refuses local-only items", async () => {
    const root = await mkdtemp(join(tmpdir(), "inbox_factcheck"));
    try {
      const vault = new Vault(nodeFs, root, { deviceKind: "pc" });
      const registry = new Registry(inboxCommands);
      const secret = await vault.createProject("Secret", { localOnly: true });
      const closed = await vault.createItem({ text: "water boils at 100C", projectId: secret.id });
      const open = await vault.createItem({ text: "water boils at 100C" });
      const { llm, prompts } = llmFor([{ claims: [] }, { claims: [] }]);
      const ctx: InboxCtx = { vault, research: () => ({ llm, searches: [search] }) };
      const run = (input: unknown) =>
        registry.invoke("inbox.factcheck", input, ctx, { caller: "agent" });

      await expect(run({ id: closed.item.id })).rejects.toThrow(/local-only/);
      expect(prompts).toHaveLength(0);
      const ok = (await run({ id: open.item.id })) as { output: { claims: unknown[] } };
      expect(ok.output.claims).toEqual([]);
      expect(prompts[0]).toContain("water boils");
      await run({ text: "Paris is in France" });
      expect(prompts[1]).toContain("Paris");
      await expect(run({})).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("inbox.translate", () => {
  it("translates foreign items and refuses without setup", async () => {
    const root = await mkdtemp(join(tmpdir(), "inbox_translate"));
    try {
      const vault = new Vault(nodeFs, root, { deviceKind: "pc" });
      const registry = new Registry(inboxCommands);
      const r = await vault.createItem({ text: "Guten Tag, das ist ein Test" });
      await vault.setStep(r.item.id, "enrich", "done", {
        changes: { ai: { title: "Test", summary: "Ein Test", language: "de" } },
      });
      const llm = {
        model: "fake",
        generateJson: async () => ({ title: "Тест", summary: "Тест", keyPoints: [], text: "Тест" }),
      };
      const run = (ctx: InboxCtx) =>
        registry.invoke("inbox.translate", {}, ctx, { caller: "agent" });

      await expect(run({ vault })).rejects.toThrow(/not set up/);
      const ok = await run({
        vault,
        translate: () => ({ llm, prefs: { keep: ["uk", "en", "ru"], to: "uk" } }),
      });
      expect(ok).toMatchObject({ status: "done", output: { kind: "done", translated: 1 } });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("inbox.process order", () => {
  const outcomes = (kinds: string[]) => {
    const ran: string[] = [];
    const steps = ["fetch", "transcribe", "enrich", "classify"].map((step, i) => ({
      step,
      run: async () => {
        ran.push(step);
        return { kind: kinds[i] ?? "done", processed: 0, message: "m" };
      },
    }));
    return { ran, steps };
  };

  it.each([["done"], ["waiting_quota"], ["needs_key"], ["offline"]])(
    "runs queues in order; translate only after a clean run (%s)",
    async (stop) => {
      const root = await mkdtemp(join(tmpdir(), "inbox_order"));
      try {
        const vault = new Vault(nodeFs, root, { deviceKind: "pc" });
        const { ran, steps } = outcomes(["done", "done", stop, "done"]);
        let translated = 0;
        const llm = {
          model: "fake",
          generateJson: async () => {
            translated++;
            return {};
          },
        };
        const r = await new Registry(inboxCommands).invoke(
          "inbox.process",
          {},
          {
            vault,
            pipeline: async () => steps as never,
            translate: () => ({ llm, prefs: { keep: [], to: "uk" } }),
          },
          { caller: "user" },
        );
        expect(ran).toEqual(["fetch", "transcribe", "enrich", "classify"]);
        const out = (r as { output: Record<string, unknown> }).output;
        expect(Object.keys(out)).toEqual(
          stop === "done"
            ? ["fetch", "transcribe", "enrich", "classify", "translate"]
            : ["fetch", "transcribe", "enrich", "classify"],
        );
        expect(translated).toBe(0);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );
});

describe("inbox news commands", () => {
  const entry = (hoursAgo: number, url: string) => ({
    sourceId: "rss-a",
    title: url,
    url,
    summary: "",
    publishedAt: new Date(Date.now() - hoursAgo * 3_600_000),
  });

  it("refreshes into the cache, skips a fresh cache, and makes a digest", async () => {
    const root = await mkdtemp(join(tmpdir(), "inbox_news"));
    try {
      const vault = new Vault(nodeFs, root, { deviceKind: "pc" });
      await vault.addSource({ type: "rss", handle: "https://a.example/feed" });
      let reads = 0;
      let cache = emptyNewsCache();
      const news = () => ({
        reader: {
          async read() {
            reads++;
            return [entry(1, "https://a.example/1"), entry(2, "https://a.example/2")];
          },
        },
        store: {
          load: async () => cache,
          save: async (c: NewsCache) => {
            cache = c;
          },
        },
      });
      const prompts: string[] = [];
      const llm = {
        model: "fake",
        async generateJson(req: { prompt: string }) {
          prompts.push(req.prompt);
          return { headline: "H", sections: [{ title: "S", points: [{ text: "P", refs: [1] }] }] };
        },
      };
      const registry = new Registry(inboxCommands);
      const run = (id: string, input: unknown, ctx: InboxCtx) =>
        registry.invoke(id, input, ctx, { caller: "agent" });

      await expect(run("inbox.news.refresh", {}, { vault })).rejects.toThrow(/not available/);

      const first = (await run("inbox.news.refresh", {}, { vault, news })) as {
        output: { refreshed: boolean; added: number };
      };
      expect(first.output).toMatchObject({ refreshed: true, added: 2 });
      const second = (await run("inbox.news.refresh", {}, { vault, news })) as {
        output: { refreshed: boolean };
      };
      expect(second.output.refreshed).toBe(false);
      expect(reads).toBe(1);

      await expect(run("inbox.digest", {}, { vault, news })).rejects.toThrow(/LIFE_GEMINI_KEY/);
      const d = (await run(
        "inbox.digest",
        { period: "day", language: "en" },
        { vault, news, research: () => ({ llm, searches: [] }) },
      )) as { output: { digest: { headline: string; entryUrls: string[] } } };
      expect(d.output.digest.headline).toBe("H");
      expect(d.output.digest.entryUrls).toEqual(["https://a.example/1", "https://a.example/2"]);
      expect(prompts[0]).toContain("Language: en");
      expect(cache.digests).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
