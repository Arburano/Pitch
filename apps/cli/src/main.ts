import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type AnyCommand, Registry, runCli } from "@study/commands";
import { RateLimiter } from "@study/core";
import { type FinanceCtx, financeCommands } from "@study/finance-module";
import {
  ClassifyRunner,
  DEFAULT_TRANSLATE_PREFS,
  EnrichRunner,
  FetchRunner,
  GeminiFlashClassifier,
  type InboxCtx,
  inboxCommands,
  type NewsCache,
  newsCacheToJson,
  parseNewsCache,
  StepQueue,
  type StepRunner,
  TelegramInbox,
  TranscribeRunner,
  type TranslatePrefs,
} from "@study/inbox";
import { type MessagesCtx, messagesCommands } from "@study/messages";
import {
  feedLimits,
  fetchClient,
  GeminiLlm,
  GROQ_LIMIT,
  GroqTranscriber,
  geminiLimits,
  HackerNewsSearch,
  HttpFeedReader,
  KeenableSearch,
  PageFetcher,
  RedditSearch,
  WEB_SEARCH_LIMITS,
  WikipediaSearch,
} from "@study/providers";
import { type BackupPolicy, parseBackupPolicy, Queue, Vault } from "@study/vault";
import { nodeBackupIo, nodeFs } from "@study/vault/node";
import { configPath, loadConfig } from "./config";
import { FileCounterStore } from "./counters";
import { FileProposalStore } from "./fileProposals";
import {
  FinanceCliError,
  financeDbPath,
  financeHelp,
  type OpenedFinance,
  openFinance,
  resolveFinanceNames,
  unavailableStore,
} from "./finance";

type Ctx = InboxCtx & MessagesCtx & FinanceCtx;

const config = await loadConfig();
const root = config.inbox.replace(/\\/g, "/");
const vault = new Vault(nodeFs, root, { deviceKind: "pc" });
const counters = new FileCounterStore(join(dirname(configPath()), "counters.json"));

/** Переклад: `LIFE_TRANSLATE_TO` (uk|en, типово uk) і `LIFE_TRANSLATE_KEEP` (мови через кому, типово uk,en,ru). */
function translatePrefs(): TranslatePrefs {
  const to = process.env.LIFE_TRANSLATE_TO?.trim().toLowerCase();
  const keep = (process.env.LIFE_TRANSLATE_KEEP ?? "")
    .split(",")
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);
  return {
    keep: keep.length > 0 ? keep : DEFAULT_TRANSLATE_PREFS.keep,
    to: to === "en" || to === "uk" ? to : DEFAULT_TRANSLATE_PREFS.to,
  };
}

/** Кеш новин: `news.json` поруч з `config.json` (поза `Inbox/`, не синхронізується); запис атомарний. */
const newsPath = join(dirname(configPath()), "news.json");
const newsStore = {
  load: async (): Promise<NewsCache> =>
    parseNewsCache(await readFile(newsPath, "utf8").catch(() => null)),
  async save(cache: NewsCache) {
    await mkdir(dirname(newsPath), { recursive: true });
    await writeFile(`${newsPath}.tmp`, JSON.stringify(newsCacheToJson(cache)));
    await rename(`${newsPath}.tmp`, newsPath);
  },
};

/** Політика бекапу — розділ `backup` у `config.json` (поза `Inbox/`); запис зберігає решту полів. */
async function readConfigJson(): Promise<Record<string, unknown>> {
  try {
    const j: unknown = JSON.parse(await readFile(configPath(), "utf8"));
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
const backupHost = {
  io: nodeBackupIo,
  defaultFolder: join(homedir(), "Documents", "ShareArchive", "Backups"),
  loadPolicy: async () => parseBackupPolicy((await readConfigJson()).backup),
  async savePolicy(policy: BackupPolicy) {
    const path = configPath();
    const current = await readConfigJson();
    // Невідомі ключі розділу `backup` (новіші версії, нотатки власника) не губимо.
    const prev =
      current.backup && typeof current.backup === "object" && !Array.isArray(current.backup)
        ? current.backup
        : {};
    const json = { ...current, backup: { ...prev, ...policy } };
    await mkdir(dirname(path), { recursive: true });
    await writeFile(`${path}.tmp`, `${JSON.stringify(json, null, 2)}\n`);
    await rename(`${path}.tmp`, path);
  },
};

const geminiKey = async () => process.env.LIFE_GEMINI_KEY;
const groqKey = async () => process.env.LIFE_GROQ_KEY;
/** Ключ ліміту Groq залежить від моделі, тому беремо його в самого транскрайбера. */
const groqLimiterKey = new GroqTranscriber({
  http: fetchClient(),
  apiKey: groqKey,
  limiter: new RateLimiter({}),
}).limiterKey;

/**
 * Finance — власна SQLite-база ПК (`LIFE_FINANCE_DB` або `finance.sqlite` поруч з `config.json`).
 * Відкривається лише для `life finance …` і `life proposals apply` (пропозиція може бути фінансовою).
 */
let finance: OpenedFinance | null = null;
let financeError: unknown = null;
const timeZone = process.env.LIFE_TZ?.trim() || undefined;
let argv = process.argv.slice(2);
const wantsHelp = argv.includes("--help") || argv[0] === "help";
if (!wantsHelp && (argv[0] === "finance" || (argv[0] === "proposals" && argv[1] === "apply"))) {
  try {
    finance = await openFinance(financeDbPath(), timeZone ? { timeZone } : {});
  } catch (e) {
    financeError = e;
  }
}

const ctx: Ctx = {
  // Registry копіює ctx (`{ ...ctx }`), тож без відкритої бази — заглушка, що падає при першому доступі.
  store: finance?.store ?? unavailableStore(financeError),
  now: () => new Date(),
  ...(timeZone ? { timeZone } : {}),
  vault,
  fs: nodeFs,
  backup: backupHost,
  queue: new Queue(nodeFs, root, { deviceId: config.deviceId, deviceKind: "pc" }),
  // Ключі — лише зі змінних середовища цього ПК (LIFE_GEMINI_KEY); у файли й Inbox/ вони не пишуться.
  pipeline: async () => {
    const http = fetchClient();
    const limiter = new RateLimiter({ ...geminiLimits(), [groqLimiterKey]: GROQ_LIMIT }, counters);
    const llm = new GeminiLlm({ http, limiter, apiKey: geminiKey });
    const transcriber = new GroqTranscriber({ http, limiter, apiKey: groqKey });
    const queue = (runner: StepRunner) => new StepQueue({ vault, retries: counters, runner });
    return [
      queue(new FetchRunner({ vault, fs: nodeFs, pages: new PageFetcher(http) })),
      queue(
        new TranscribeRunner({
          vault,
          fs: nodeFs,
          transcriber,
          hasKey: async () => Boolean(await groqKey()),
        }),
      ),
      queue(new EnrichRunner(vault, llm)),
      queue(new ClassifyRunner(vault, new GeminiFlashClassifier(llm))),
    ];
  },
  translate: () => {
    if (!process.env.LIFE_GEMINI_KEY) return null;
    const limiter = new RateLimiter(geminiLimits(), counters);
    const llm = new GeminiLlm({ http: fetchClient(), limiter, apiKey: geminiKey });
    return { llm, prefs: translatePrefs() };
  },
  // Telegram-бот на Apps Script: адреса веб-застосунку й API_KEY — лише зі змінних середовища.
  telegram: () => {
    const url = process.env.LIFE_TG_URL;
    const key = process.env.LIFE_TG_KEY;
    if (!url || !key) return null;
    return { inbox: new TelegramInbox({ http: fetchClient(), url, key }), fs: nodeFs };
  },
  // Новини: джерела з vault, читання через HttpFeedReader, кеш у теці конфігурації.
  news: () => ({
    reader: new HttpFeedReader(new RateLimiter(feedLimits, counters), fetchClient()),
    store: newsStore,
  }),
  // Research і fact-check: Gemini + веб-пошуки (Keenable з ключем або публічний, Wikipedia, HN, Reddit).
  research: () => {
    if (!process.env.LIFE_GEMINI_KEY) return null;
    const http = fetchClient();
    const limiter = new RateLimiter({ ...geminiLimits(), ...WEB_SEARCH_LIMITS }, counters);
    const llm = new GeminiLlm({ http, limiter, apiKey: async () => process.env.LIFE_GEMINI_KEY });
    const d = { http, limiter };
    return {
      llm,
      searches: [
        new KeenableSearch({ ...d, apiKey: async () => process.env.LIFE_KEENABLE_KEY }),
        new WikipediaSearch(d),
        new HackerNewsSearch(d),
        new RedditSearch(d),
      ],
    };
  },
};
const commands: AnyCommand<Ctx>[] = [...inboxCommands, ...messagesCommands, ...financeCommands];
const registry = new Registry(commands, new FileProposalStore(join(config.inbox, "proposals")));

try {
  if (argv[0] === "finance" && !wantsHelp) {
    if (financeError) throw financeError;
    // Назви рахунків і категорій → id до виклику, тож і пропозиція зберігає id.
    argv = await resolveFinanceNames(argv, ctx);
  }
  process.exitCode = await runCli(argv, registry, ctx, {
    out: (t) => process.stdout.write(`${t}\n`),
    err: (t) => process.stderr.write(`${t}\n`),
  });
  if (wantsHelp && argv.includes("finance"))
    process.stdout.write(`${financeHelp(financeDbPath())}\n`);
} catch (e) {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exitCode = e instanceof FinanceCliError ? 2 : 1;
} finally {
  finance?.close();
}
await counters.save();
