import { type AnyCommand, defineCommand } from "@study/commands";
import type { FeedReader, Llm, WebSearch } from "@study/providers";
import {
  BACKUP_LIMIT_CLI,
  type BackupIo,
  type BackupPolicy,
  backupName,
  DEFAULT_BACKUP_POLICY,
  type ItemEntry,
  isBackupDue,
  join,
  memoryBackupIo,
  rotateBackups,
  type Vault,
  type VaultFs,
} from "@study/vault";
import { z } from "zod";
import { isNewsStale, makeDigest, type NewsCacheStore, refreshNews } from "./news";
import type { QueueOutcome, StepQueue } from "./pipeline/stepQueue";
import { type TranslateOutcome, type TranslatePrefs, translatePending } from "./pipeline/translate";
import { FactChecker, type FactCheckReport, Researcher, type ResearchResult } from "./research";
import { DIGEST_PERIODS } from "./research/digest";
import { findItems, passagesFor } from "./search";
import { type PullResult, pullTelegram, type TelegramInbox } from "./telegram";

/** Бекап на цьому пристрої: потоковий IO і політика поза `Inbox/` (у CLI — `config.json`). */
export interface BackupHost {
  io: BackupIo;
  loadPolicy(): Promise<BackupPolicy>;
  savePolicy(policy: BackupPolicy): Promise<void>;
  /** Тека копій, коли `policy.folder` не задано. */
  defaultFolder: string;
}

/** Контекст команд Archive: відкритий vault (`Inbox/`) і, якщо хост уміє, черги кроків конвеєра. */
export interface InboxCtx {
  vault: Vault;
  /** Файлова система для `inbox.backup` / `inbox.restore` (zip поза `Inbox/`); немає — недоступно. */
  fs?: VaultFs;
  /** Політика й потоковий IO бекапу; немає — копія в пам'яті з типовою політикою. */
  backup?: BackupHost;
  /** Черги кроків у порядку виконання (`fetch`, далі `enrich`); немає — обробка недоступна. */
  pipeline?: () => Promise<StepQueue[]>;
  /** Модель і налаштування перекладу; немає — переклад не налаштовано. */
  translate?: () => { llm: Llm; prefs: TranslatePrefs } | null;
  /** Telegram-бот (Apps Script): клієнт і файлова система для тимчасових файлів; немає — не налаштовано. */
  telegram?: () => { inbox: TelegramInbox; fs: VaultFs } | null;
  /** LLM і веб-пошуки для research / fact-check; немає — не налаштовано. */
  research?: () => { llm: Llm; searches: WebSearch[] } | null;
  /** Читач стрічок і локальний кеш News (поза `Inbox/`); немає — News недоступні. */
  news?: () => { reader: FeedReader; store: NewsCacheStore } | null;
}

/** Короткий вигляд запису для агента й CLI. */
export interface ItemSummary {
  id: string;
  createdAt: string;
  kind: string;
  title: string | null;
  url: string | null;
  platform: string | null;
  topics: string[];
  tags: string[];
  summary: string | null;
  pinned: boolean;
  pending: string[];
}

export function summarize(e: ItemEntry): ItemSummary {
  const i = e.item;
  return {
    id: i.id,
    createdAt: i.json.createdAt as string,
    kind: i.kind,
    title: e.title ?? null,
    url: i.url ?? null,
    platform: i.platform ?? null,
    topics: i.projectIds,
    tags: i.tags,
    summary: i.aiSummary ?? null,
    pinned: i.pinned,
    pending: Object.entries(i.status)
      .filter(
        ([, s]) =>
          s === "pending" || s === "running" || s === "waiting_quota" || s === "waiting_pc",
      )
      .map(([step]) => step),
  };
}

/** `today`, `7d`, `24h` або ISO-дата → момент часу. */
export function parseSince(since: string, now: Date): Date {
  if (since === "today") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const rel = /^(\d+)([hd])$/.exec(since);
  if (rel)
    return new Date(now.getTime() - Number(rel[1]) * (rel[2] === "h" ? 3_600_000 : 86_400_000));
  const d = new Date(since);
  if (Number.isNaN(d.getTime()))
    throw new Error(`Bad --since "${since}": use today, 24h, 7d or an ISO date`);
  return d;
}

const idInput = z.object({ id: z.string().describe("item id (UUIDv7)") });

export const inboxAdd = defineCommand({
  id: "inbox.add",
  summary: "Save a link or text to the archive",
  input: z.object({
    text: z.string().min(1).describe("URL or text, saved verbatim"),
    note: z.string().optional().describe("user's comment"),
    topic: z.string().optional().describe("topic id; omit to let the classifier choose"),
    skipVideo: z.boolean().optional().describe("keep only the preview and description of a video"),
  }),
  mutates: true,
  run: async (input, ctx: InboxCtx) => {
    const r = await ctx.vault.createItem({
      text: input.text,
      ...(input.note ? { note: input.note } : {}),
      ...(input.topic ? { projectId: input.topic } : {}),
      ...(input.skipVideo ? { skipVideo: true } : {}),
    });
    const entry = await ctx.vault.readEntry(r.item.id);
    return { result: r.type, item: entry ? summarize(entry) : null };
  },
});

export const inboxList = defineCommand({
  id: "inbox.list",
  summary: "List saved items, newest first",
  input: z.object({
    since: z.string().optional().describe("today, 24h, 7d or an ISO date"),
    topic: z.string().optional(),
    query: z.string().optional().describe("words that must all appear in the item's text"),
    limit: z.number().int().positive().default(20),
  }),
  mutates: false,
  run: async (input, ctx: InboxCtx) => {
    const now = new Date();
    const since = input.since ? parseSince(input.since, now) : null;
    const words = (input.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const all = await ctx.vault.listItems();
    return all
      .filter((e) => !since || e.item.createdAt >= since)
      .filter((e) => !input.topic || e.item.projectIds.includes(input.topic))
      .filter((e) => {
        if (words.length === 0) return true;
        const hay = `${e.title ?? ""}\n${e.item.aiSummary ?? ""}\n${e.fullText}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .slice(0, input.limit)
      .map(summarize);
  },
});

export const inboxShow = defineCommand({
  id: "inbox.show",
  summary: "Show one item with its text, summary and outline",
  input: idInput.extend({ maxChars: z.number().int().positive().default(8000) }),
  mutates: false,
  run: async (input, ctx: InboxCtx) => {
    const e = await ctx.vault.readEntry(input.id);
    if (!e) throw new Error(`Item ${input.id} not found`);
    return {
      ...summarize(e),
      note: e.item.userNote ?? null,
      keyPoints: e.item.keyPoints,
      outline: e.item.outline,
      text: e.fullText.slice(0, input.maxChars),
      status: e.item.status,
      errors: e.item.errors,
    };
  },
});

export const inboxPin = defineCommand({
  id: "inbox.pin",
  summary: "Pin or unpin an item",
  input: idInput.extend({ pinned: z.boolean().default(true) }),
  mutates: true,
  run: async (input, ctx: InboxCtx) => (await ctx.vault.setPinned(input.id, input.pinned)).pinned,
});

export const inboxSetTopics = defineCommand({
  id: "inbox.set-topics",
  summary: "Replace an item's topics (the first one is primary)",
  input: idInput.extend({ topics: z.array(z.string()).min(1) }),
  mutates: true,
  run: async (input, ctx: InboxCtx) =>
    (await ctx.vault.setProjects(input.id, input.topics)).projectIds,
});

export const inboxDelete = defineCommand({
  id: "inbox.delete",
  summary: "Move an item to the trash (restorable for 30 days)",
  input: idInput,
  mutates: true,
  run: async (input, ctx: InboxCtx) => {
    await ctx.vault.deleteItem(input.id);
    return { deleted: input.id };
  },
});

export const inboxBackup = defineCommand({
  id: "inbox.backup",
  summary:
    "Write a .zip backup of the archive by the device backup policy (topics, limits); --auto only when due, then rotate",
  input: z.object({
    path: z
      .string()
      .optional()
      .describe(
        "where to write the .zip (with --auto: the folder); default share-archive-YYYYMMDD-HHmmss.zip in the cwd, or the policy folder with --auto",
      ),
    auto: z
      .boolean()
      .optional()
      .describe("scheduled run: only if auto backups are on and the interval has passed"),
  }),
  // Пише новий файл поза архівом; з --auto ще й видаляє найстаріші копії в теці й оновлює час у конфігурації.
  mutates: true,
  run: async (input, ctx: InboxCtx) => {
    const fs = ctx.fs;
    if (!fs) throw new Error("Backups are not available here");
    const now = new Date();
    const policy = (await ctx.backup?.loadPolicy()) ?? DEFAULT_BACKUP_POLICY;
    const io = ctx.backup?.io ?? memoryBackupIo(fs, { maxBytes: BACKUP_LIMIT_CLI });
    let path: string;
    let folder: string | null = null;
    if (input.auto) {
      if (!policy.auto) return { skipped: "auto backups are off in the backup policy" };
      if (!isBackupDue(policy.lastBackupAt, policy.every, now))
        return { skipped: "not due yet", lastBackupAt: policy.lastBackupAt ?? null };
      folder = input.path ?? policy.folder ?? ctx.backup?.defaultFolder ?? ".";
      path = join(folder, backupName(now, { seconds: true }));
    } else path = input.path ?? backupName(now, { seconds: true });

    const { bytes, plan } = await ctx.vault.writeBackup(io, path, policy, { now });
    const rotated: string[] = [];
    if (folder !== null) {
      const names = (await fs.list(folder)).filter((e) => !e.isDir).map((e) => e.name);
      for (const name of rotateBackups(names, policy.keep)) {
        await fs.remove(join(folder, name));
        rotated.push(name);
      }
    }
    await ctx.backup?.savePolicy({ ...policy, lastBackupAt: now.toISOString() });
    return { path, bytes, files: plan.files.length, skipped: plan.skipped, rotated };
  },
});

export const inboxRestore = defineCommand({
  id: "inbox.restore",
  summary: "Restore a .zip backup: adds missing items and topics, never overwrites existing ones",
  input: z.object({ path: z.string().min(1).describe("the .zip made by inbox.backup") }),
  mutates: true,
  run: async (input, ctx: InboxCtx) => {
    if (!ctx.fs) throw new Error("Backups are not available here");
    const io = ctx.backup?.io ?? memoryBackupIo(ctx.fs, { maxBytes: BACKUP_LIMIT_CLI });
    return { restored: await ctx.vault.restoreBackupFrom(io, input.path) };
  },
});

export const inboxTrashList = defineCommand({
  id: "inbox.trash.list",
  summary: "List items in the trash, most recently deleted first (kept for 30 days)",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: InboxCtx) =>
    (await ctx.vault.listTrash()).map((e) => ({
      ...summarize(e),
      deletedAt: typeof e.item.json.deletedAt === "string" ? e.item.json.deletedAt : null,
    })),
});

export const inboxTrashRestore = defineCommand({
  id: "inbox.trash.restore",
  summary: "Move an item from the trash back to the archive",
  input: idInput,
  mutates: true,
  run: async (input, ctx: InboxCtx) => {
    await ctx.vault.restoreItem(input.id);
    return { restored: input.id };
  },
});

export const inboxTrashEmpty = defineCommand({
  id: "inbox.trash.empty",
  summary: "Delete trashed items for good (all, or only those deleted more than N days ago)",
  input: z.object({
    olderThanDays: z.number().positive().optional().describe("omit to empty the whole trash"),
  }),
  mutates: true,
  run: async (input, ctx: InboxCtx) => {
    const cutoff =
      input.olderThanDays === undefined
        ? undefined
        : new Date(Date.now() - input.olderThanDays * 86_400_000);
    return { removed: await ctx.vault.emptyTrash(cutoff) };
  },
});

export const topicList = defineCommand({
  id: "inbox.topic.list",
  summary: "List archive topics",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: InboxCtx) =>
    (await ctx.vault.listProjects()).map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      localOnly: p.localOnly,
    })),
});

export const topicAdd = defineCommand({
  id: "inbox.topic.add",
  summary: "Create an archive topic",
  input: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    localOnly: z.boolean().optional().describe("never send this topic's items to AI APIs"),
  }),
  mutates: true,
  run: async (input, ctx: InboxCtx) => {
    const p = await ctx.vault.createProject(input.name, {
      ...(input.description ? { description: input.description } : {}),
      ...(input.localOnly ? { localOnly: true } : {}),
    });
    return { id: p.id, name: p.name };
  },
});

export const inboxProcess = defineCommand({
  id: "inbox.process",
  summary: "Process pending items now: download pages and videos, then summarize and tag them",
  input: z.object({}),
  // Пише лише похідні шари (content.md, ai, медіа з посилання); оригінал не змінюється.
  mutates: false,
  run: async (_input, ctx: InboxCtx) => {
    if (!ctx.pipeline) throw new Error("Processing is not available here");
    await ctx.vault.resolveConflicts();
    const steps: Record<string, QueueOutcome | TranslateOutcome> = {};
    for (const q of await ctx.pipeline()) steps[q.step] = await q.run();
    // Переклад — після черг, якщо вони не зупинились на квоті, ключі чи мережі.
    const tr = ctx.translate?.();
    if (tr && Object.values(steps).every((o) => o.kind === "done"))
      steps.translate = await translatePending({ vault: ctx.vault, ...tr });
    return steps;
  },
});

export const inboxTranslate = defineCommand({
  id: "inbox.translate",
  summary: "Translate saved items written in other languages into your language",
  input: z.object({}),
  // Пише лише похідний шар translation.json; оригінал не змінюється.
  mutates: false,
  run: async (_input, ctx: InboxCtx): Promise<TranslateOutcome> => {
    const tr = ctx.translate?.();
    if (!tr) throw new Error("Translation is not set up: set LIFE_GEMINI_KEY");
    return translatePending({ vault: ctx.vault, ...tr });
  },
});

export const inboxTelegramPull = defineCommand({
  id: "inbox.telegram.pull",
  summary:
    "Save posts sent to the Telegram bot into the archive (topics of a forum group become topics)",
  input: z.object({}),
  // Зберігає те, що власник сам надіслав боту, — так само, як Share; нічого не змінює й не видаляє.
  mutates: false,
  run: async (_input, ctx: InboxCtx): Promise<PullResult> => {
    const tg = ctx.telegram?.();
    if (!tg) throw new Error("Telegram bot is not set up: set LIFE_TG_URL and LIFE_TG_KEY");
    return pullTelegram(tg.inbox, ctx.vault, tg.fs);
  },
});

export const inboxSearch = defineCommand({
  id: "inbox.search",
  summary: "Find items containing all the given words (title, text, note, url, summary, tags)",
  input: z.object({
    query: z.string().min(1).describe("words that must all appear"),
    limit: z.number().int().positive().default(20),
  }),
  mutates: false,
  run: async (input, ctx: InboxCtx) => {
    const found = findItems(await ctx.vault.listItems(), input.query);
    return found
      .sort((a, b) => b.item.createdAt.getTime() - a.item.createdAt.getTime())
      .slice(0, input.limit)
      .map(summarize);
  },
});

export const inboxAskPassages = defineCommand({
  id: "inbox.ask.passages",
  summary: "Best passages from the archive for a question, one per item, best first",
  input: z.object({
    question: z.string().min(1),
    limit: z.number().int().positive().default(6),
  }),
  mutates: false,
  run: async (input, ctx: InboxCtx) =>
    passagesFor(await ctx.vault.listItems(), input.question, input.limit).map((p) => ({
      id: p.entry.item.id,
      title: p.entry.title ?? null,
      score: p.score,
      text: p.text,
    })),
});

function researchDeps(ctx: InboxCtx): { llm: Llm; searches: WebSearch[] } {
  const r = ctx.research?.();
  if (!r) throw new Error("Research is not set up: set LIFE_GEMINI_KEY");
  return r;
}

/** Ідентифікатори тем, закритих для зовнішніх API. */
async function localOnlyTopics(ctx: InboxCtx): Promise<Set<string>> {
  return new Set((await ctx.vault.listProjects()).filter((p) => p.localOnly).map((p) => p.id));
}

export const inboxResearch = defineCommand({
  id: "inbox.research",
  summary: "Research a question: what the archive holds, what is new on the web, what is missing",
  input: z.object({ question: z.string().min(1) }),
  // Лише читає архів і викликає зовнішні API; нічого не записує.
  mutates: false,
  run: async (input, ctx: InboxCtx): Promise<ResearchResult> => {
    const deps = researchDeps(ctx);
    const closed = await localOnlyTopics(ctx);
    // Записи з local-only тем не потрапляють у запити до LLM.
    const entries = (await ctx.vault.listItems()).filter(
      (e) => !e.item.projectIds.some((id) => closed.has(id)),
    );
    const archive = passagesFor(entries, input.question).map((p) => p.entry);
    return new Researcher(deps).run(input.question, archive);
  },
});

export const inboxFactcheck = defineCommand({
  id: "inbox.factcheck",
  summary: "Fact-check an item's text or the given text against web sources",
  input: z
    .object({
      id: z.string().optional().describe("item id (UUIDv7)"),
      text: z.string().min(1).optional(),
    })
    .refine((v) => (v.id === undefined) !== (v.text === undefined), {
      message: "Give either id or text",
    }),
  // Лише читає й викликає зовнішні API; нічого не записує.
  mutates: false,
  run: async (input, ctx: InboxCtx): Promise<FactCheckReport> => {
    const deps = researchDeps(ctx);
    let text = input.text ?? "";
    if (input.id !== undefined) {
      const e = await ctx.vault.readEntry(input.id);
      if (!e) throw new Error(`Item ${input.id} not found`);
      const closed = await localOnlyTopics(ctx);
      if (e.item.projectIds.some((id) => closed.has(id)))
        throw new Error(`Item ${input.id} is in a local-only topic: it is never sent to AI APIs`);
      text = e.fullText;
    }
    return new FactChecker(deps).check(text);
  },
});

function newsDeps(ctx: InboxCtx): { reader: FeedReader; store: NewsCacheStore } {
  const n = ctx.news?.();
  if (!n) throw new Error("News are not available here");
  return n;
}

export const inboxNewsRefresh = defineCommand({
  id: "inbox.news.refresh",
  summary: "Read the enabled news sources into the local news cache (not into the archive)",
  input: z.object({
    force: z.boolean().default(false).describe("read even if the cache is fresher than 30 minutes"),
  }),
  // Пише лише локальний кеш новин (поза Inbox/); архів не змінюється.
  mutates: false,
  run: async (input, ctx: InboxCtx) => {
    const { reader, store } = newsDeps(ctx);
    const now = new Date();
    const cache = await store.load();
    if (!input.force && !isNewsStale(cache, now))
      return { refreshed: false, entries: cache.entries.length, added: 0, errors: cache.errors };
    const { cache: next, added } = await refreshNews(cache, {
      reader,
      sources: await ctx.vault.listSources(),
      now,
    });
    await store.save(next);
    return { refreshed: true, entries: next.entries.length, added, errors: next.errors };
  },
});

export const inboxDigest = defineCommand({
  id: "inbox.digest",
  summary: "AI digest of the cached news for a period: themes, points, links to the entries",
  input: z.object({
    period: z.enum(DIGEST_PERIODS).default("day").describe("hours4, day, week or month"),
    language: z.string().min(2).default("uk").describe("language of the digest, e.g. uk or en"),
    refresh: z.boolean().default(false).describe("read the sources first if the cache is stale"),
  }),
  // Пише лише локальний кеш новин (поза Inbox/); архів не змінюється.
  mutates: false,
  run: async (input, ctx: InboxCtx) => {
    const { reader, store } = newsDeps(ctx);
    const r = ctx.research?.();
    if (!r) throw new Error("Digest is not set up: set LIFE_GEMINI_KEY");
    const now = new Date();
    const sources = await ctx.vault.listSources();
    let cache = await store.load();
    if (input.refresh && isNewsStale(cache, now))
      cache = (await refreshNews(cache, { reader, sources, now })).cache;
    const next = await makeDigest(cache, {
      llm: r.llm,
      period: input.period,
      language: input.language,
      sources,
      now,
    });
    if (!next) {
      await store.save(cache);
      return { digest: null, reason: "Nothing new in this period" };
    }
    await store.save(next);
    return { digest: next.digests.find((d) => d.period === input.period) ?? null };
  },
});

export const inboxCommands: AnyCommand<InboxCtx>[] = [
  inboxAdd,
  inboxList,
  inboxShow,
  inboxSearch,
  inboxAskPassages,
  inboxResearch,
  inboxFactcheck,
  inboxNewsRefresh,
  inboxDigest,
  inboxPin,
  inboxSetTopics,
  inboxDelete,
  inboxTrashList,
  inboxTrashRestore,
  inboxTrashEmpty,
  inboxBackup,
  inboxRestore,
  inboxProcess,
  inboxTranslate,
  inboxTelegramPull,
  topicList,
  topicAdd,
];
