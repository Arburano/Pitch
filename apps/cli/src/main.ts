import { dirname, join } from "node:path";
import { type AnyCommand, Registry, runCli } from "@study/commands";
import { RateLimiter } from "@study/core";
import {
  EnrichRunner,
  FetchRunner,
  type InboxCtx,
  inboxCommands,
  StepQueue,
  TelegramInbox,
} from "@study/inbox";
import { type MessagesCtx, messagesCommands } from "@study/messages";
import {
  fetchClient,
  GeminiLlm,
  geminiLimits,
  HackerNewsSearch,
  KeenableSearch,
  PageFetcher,
  RedditSearch,
  WEB_SEARCH_LIMITS,
  WikipediaSearch,
} from "@study/providers";
import { Queue, Vault } from "@study/vault";
import { nodeFs } from "@study/vault/node";
import { configPath, loadConfig } from "./config";
import { FileCounterStore } from "./counters";
import { FileProposalStore } from "./fileProposals";

type Ctx = InboxCtx & MessagesCtx;

const config = await loadConfig();
const root = config.inbox.replace(/\\/g, "/");
const vault = new Vault(nodeFs, root, { deviceKind: "pc" });
const counters = new FileCounterStore(join(dirname(configPath()), "counters.json"));

const ctx: Ctx = {
  vault,
  queue: new Queue(nodeFs, root, { deviceId: config.deviceId, deviceKind: "pc" }),
  // Ключі — лише зі змінних середовища цього ПК (LIFE_GEMINI_KEY); у файли й Inbox/ вони не пишуться.
  pipeline: async () => {
    const http = fetchClient();
    const limiter = new RateLimiter(geminiLimits(), counters);
    const llm = new GeminiLlm({ http, limiter, apiKey: async () => process.env.LIFE_GEMINI_KEY });
    return [
      new StepQueue({
        vault,
        retries: counters,
        runner: new FetchRunner({ vault, fs: nodeFs, pages: new PageFetcher(http) }),
      }),
      new StepQueue({ vault, retries: counters, runner: new EnrichRunner(vault, llm) }),
    ];
  },
  // Telegram-бот на Apps Script: адреса веб-застосунку й API_KEY — лише зі змінних середовища.
  telegram: () => {
    const url = process.env.LIFE_TG_URL;
    const key = process.env.LIFE_TG_KEY;
    if (!url || !key) return null;
    return { inbox: new TelegramInbox({ http: fetchClient(), url, key }), fs: nodeFs };
  },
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
const commands: AnyCommand<Ctx>[] = [...inboxCommands, ...messagesCommands];
const registry = new Registry(commands, new FileProposalStore(join(config.inbox, "proposals")));

process.exitCode = await runCli(process.argv.slice(2), registry, ctx, {
  out: (t) => process.stdout.write(`${t}\n`),
  err: (t) => process.stderr.write(`${t}\n`),
});
await counters.save();
