import { fetchClient, type HttpClient, type Llm, response } from "@study/providers";
import { MemoryFs, Vault, type VaultFs } from "@study/vault";
import type { ArchivePlatform, SecretKey } from "./index";
import { mockDownloader } from "./mockDownloader";
import type { PickedFile, PickedFiles, ShareHost, SharePayload } from "./shareTarget";

/**
 * Фальшивий Share для браузера: `window.__mockShare({ text, files: [{ name, content }] })`
 * кладе payload у чергу й будить підписників, як сигнал `share-received`.
 */
function mockShareHost(fs: VaultFs): ShareHost {
  const queue: SharePayload[] = [];
  const listeners = new Set<() => void>();
  (globalThis as unknown as { __mockShare?: unknown }).__mockShare = async (p: {
    text?: string | null;
    subject?: string | null;
    files?: { name: string; content?: string; mime?: string }[];
  }) => {
    const files: SharePayload["files"] = [];
    for (const [i, f] of (p.files ?? []).entries()) {
      const dir = `/cache/shared/${Date.now()}`;
      await fs.mkdir(dir);
      const path = `${dir}/${i}-${f.name}`;
      const bytes = new TextEncoder().encode(f.content ?? "demo");
      await fs.writeBytes(path, bytes);
      files.push({ path, name: f.name, mime: f.mime ?? null, size: bytes.length });
    }
    queue.push({ text: p.text ?? null, subject: p.subject ?? null, files });
    for (const l of listeners) l();
  };
  return {
    supported: true,
    take: async () => queue.shift() ?? null,
    finish: async () => {
      console.info("[mock] share.finish()");
    },
    listen: async (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

/** Браузер: прихований `<input type=file>`, байти — у пам'ять mock-fs. */
function mockPickFiles(fs: VaultFs): () => Promise<PickedFiles> {
  return () =>
    new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.onchange = async () => {
        const dir = `/picked/${Date.now()}`;
        await fs.mkdir(dir);
        const out: PickedFile[] = [];
        for (const f of Array.from(input.files ?? [])) {
          const bytes = new Uint8Array(await f.arrayBuffer());
          await fs.writeBytes(`${dir}/${f.name}`, bytes);
          out.push({
            path: `${dir}/${f.name}`,
            name: f.name,
            size: bytes.length,
            ...(f.type ? { mime: f.type } : {}),
          });
        }
        resolve({ files: out, skipped: 0 });
      };
      input.oncancel = () => resolve({ files: [], skipped: 0 });
      input.click();
    });
}

/** Браузер: файли в пам'яті, ключі в пам'яті вкладки (не в localStorage), справжній `fetch` (з CORS). */
export function mockPlatform(): ArchivePlatform {
  const secrets = new Map<SecretKey, string>();
  const fs = new MemoryFs();
  return {
    mock: true,
    fs,
    share: mockShareHost(fs),
    downloader: mockDownloader(fs),
    pickFiles: mockPickFiles(fs),
    http: fetchClient(),
    inboxPath: async () => "/Inbox",
    defaultInboxPath: async () => "/Inbox",
    setInboxPath: async () => "/Inbox",
    pickFolder: async () => null,
    // Браузер: zip скачується як файл, а вибирається через тимчасове поле вибору файлу.
    saveBackup: async (name, data) => {
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(data)], { type: "application/zip" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return true;
    },
    pickBackup: () =>
      new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".zip,application/zip";
        input.onchange = async () => {
          const file = input.files?.[0];
          resolve(file ? new Uint8Array(await file.arrayBuffer()) : null);
        };
        input.oncancel = () => resolve(null);
        input.click();
      }),
    // Без Rust: копія збирається в пам'яті й скачується (`saveBackup`), відновлення — з байтів.
    backups: null,
    secrets: {
      get: async (key) => secrets.get(key) ?? null,
      set: async (key, value) => {
        if (value === null) secrets.delete(key);
        else secrets.set(key, value);
      },
    },
    openUrl: async (url) => {
      globalThis.open?.(url, "_blank", "noopener");
    },
    openPath: async () => {
      throw new Error("Files open only in the app");
    },
    fileSrc: () => null,
  };
}

/** Браузерний vault з демо-записами для `pnpm --filter @study/archive dev` і скріншотів. */
export async function createMockVault(fs: VaultFs): Promise<Vault> {
  const day = 86_400_000;
  let now: Date | null = new Date(Date.now() - 2 * day);
  const vault = new Vault(fs, "/Inbox", { deviceKind: "pc", clock: () => now ?? new Date() });
  const seed = async (text: string, note?: string) => {
    await vault.createItem({ text, ...(note ? { note } : {}) });
    now = new Date((now ?? new Date()).getTime() + 5 * 3_600_000);
  };
  const show = await vault.createProject("Show", { description: "Ідеї для шоу" });
  const fetched = async (text: string, title: string, body: string, topic?: boolean) => {
    const r = await vault.createItem({ text });
    await vault.saveFetched(r.item.id, { content: `# ${title}\n\n${body}`, source: { title } });
    if (topic) await vault.setProjects(r.item.id, [show.id]);
    now = new Date((now ?? new Date()).getTime() + 2 * 3_600_000);
    return r.item.id;
  };
  now = new Date(Date.now() - 9 * day);
  await seed("https://github.com/tauri-apps/tauri");
  now = new Date(Date.now() - day - 6 * 3_600_000);
  await fetched(
    "https://dou.ua/lenta/articles/growth-marketing/",
    "Growth-маркетинг: як перетворити залучення користувачів на зростання",
    "Growth-маркетинг: як перетворити залучення користувачів на зростання продукту, а не лише трафіку.",
    true,
  );
  await fetched(
    "https://x.com/Unknown_Game2/status/1",
    "Discussion on an upcoming first-person mystery exploration game",
    "X (formerly Twitter) · https://x.com/Unknown_Game2 - Unknown@Unknown_Game2",
    true,
  );
  await seed("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "подивитися ввечері");
  await seed("Ідея: тижневий огляд бюджету по неділях — агент збирає витрати й підписки.");
  now = new Date(Date.now() - 3 * 3_600_000);
  const post = await fetched(
    "https://www.youtube.com/post/UgkxyuoOfC8IMyQBQLnIS-_h2Z5ZgTYzq-lq",
    "YouTube: CleverMind",
    "Пост спільноти з картинкою і посиланнями на джерела.",
  );
  await vault.setPinned(post, true);
  now = new Date(Date.now() - 30 * 60_000);
  const article = await vault.createItem({ text: "https://example.com/5x5-strength-program" });
  await vault.saveFetched(article.item.id, {
    content:
      "# 5×5: проста силова програма\n\nТри тренування на тиждень, п'ять підходів по п'ять повторень.",
    source: { title: "5×5: проста силова програма" },
  });
  // Пост німецькою з готовим перекладом (перемикач «Оригінал / Переклад»).
  const german = await vault.createItem({ text: "https://example.de/beitrag/kaltes-wasser" });
  await vault.saveFetched(german.item.id, {
    content:
      "# Kaltes Wasser am Morgen\n\nEine kalte Dusche am Morgen weckt auf und stärkt die Routine.",
    source: { title: "Kaltes Wasser am Morgen" },
  });
  await vault.updateItem(german.item.id, {
    ai: {
      language: "de",
      title: "Kaltes Wasser am Morgen",
      summary: "Eine kalte Dusche am Morgen kann Wachheit und Routine stärken.",
      keyPoints: ["Kurz und kalt duschen", "Jeden Tag zur gleichen Zeit"],
    },
  });
  await vault.writeItemLayer(german.item.id, "translation.json", {
    schemaVersion: 1,
    from: "de",
    to: "uk",
    title: "Холодна вода зранку",
    summary: "Холодний душ зранку може підсилити бадьорість і звичку.",
    keyPoints: ["Приймати душ коротко і холодно", "Щодня в той самий час"],
    text: "Холодний душ зранку будить і зміцнює режим.",
    model: "mock",
    translatedAt: new Date().toISOString(),
  });
  // Запис без теми, де AI вагається: пропозиції тем у «Без теми» й на екрані запису.
  const fitness = await vault.createProject("Fitness");
  const unsure = await vault.createItem({
    text: "Ідея: тренування вдома з гумкою, три рази на тиждень.",
  });
  await vault.setStep(unsure.item.id, "classify", "needs_review", {
    changes: {
      candidates: [
        { id: fitness.id, p: 0.55 },
        { id: show.id, p: 0.3 },
        { id: "__new__", p: 0.1 },
      ],
    },
  });
  // Джерела новин: читаються через фальшивий http (`mockNewsHttp`), без мережі.
  await vault.addSource({ type: "hackernews", handle: "front_page" });
  await vault.addSource({
    type: "rss",
    handle: "https://www.theverge.com/rss/index.xml",
    name: "The Verge",
  });
  await vault.addSource({ type: "subreddit", handle: "LocalLLaMA" });
  now = null; // далі — справжній час
  return vault;
}

const NEWS_POSTS: { hoursAgo: number; title: string; summary: string }[] = [
  {
    hoursAgo: 1,
    title: "Small open model matches last year's flagship on coding tasks",
    summary:
      "Benchmarks show a 9B model running on a laptop close to the big models of a year ago, which makes local assistants practical.",
  },
  {
    hoursAgo: 3,
    title: "Browser vendors agree on a shared storage partitioning scheme",
    summary:
      "Third-party storage will be partitioned by site in all major browsers by next spring.",
  },
  {
    hoursAgo: 7,
    title: "New e-ink tablet adds a colour layer and a week of battery",
    summary: "The device targets note takers and readers who want paper-like screens.",
  },
  {
    hoursAgo: 27,
    title: "Rust 2027 edition: what changes for async code",
    summary: "The upcoming edition tightens lifetimes in async closures and simplifies traits.",
  },
  {
    hoursAgo: 52,
    title: "Why a week of cold showers did not change my sleep",
    summary: "A small self-experiment with a wearable: the data is noisy, the habit stuck.",
  },
  {
    hoursAgo: 24 * 6,
    title: "A field guide to local-first sync with plain files",
    summary: "Folders, conflict files and a few rules are enough for one-person apps.",
  },
];

const rssXml = (site: string) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>${site}</title>${NEWS_POSTS.map(
    (p, i) =>
      `<item><title>${p.title}</title><link>https://news.example/${encodeURIComponent(site)}/${i}</link><description>${p.summary}</description><pubDate>${new Date(Date.now() - p.hoursAgo * 3_600_000 - i * 61_000).toUTCString()}</pubDate></item>`,
  ).join("")}</channel></rss>`;

/** Фальшивий http для вкладки «Новини» в браузері: стрічки, Hacker News і сторінки статей без мережі. */
export function mockNewsHttp(): HttpClient {
  return {
    async request(req) {
      const url = req.url;
      if (url.includes("hn.algolia.com")) {
        const hits = NEWS_POSTS.slice(0, 4).map((p, i) => ({
          title: `HN: ${p.title}`,
          url: `https://news.example/hn/${i}`,
          objectID: String(100 + i),
          points: 120 - i * 20,
          num_comments: 40 - i * 5,
          created_at: new Date(Date.now() - (p.hoursAgo + 1) * 3_600_000).toISOString(),
        }));
        return response(200, JSON.stringify({ hits }), { "content-type": "application/json" }, url);
      }
      if (url.includes("reddit.com")) {
        return response(
          200,
          rssXml("r/LocalLLaMA"),
          { "content-type": "application/rss+xml" },
          url,
        );
      }
      if (url.includes("news.example")) {
        const body = Array.from(
          { length: 4 },
          (_, i) =>
            `<p>Paragraph ${i + 1}. This is a demo article shown without network access. It is long enough to be treated as readable text by the page extractor, so the reader view has something to show.</p>`,
        ).join("");
        return response(
          200,
          `<html><head><title>Demo article</title><meta property="og:site_name" content="Example News"></head><body><article><h1>Demo article</h1>${body}</article></body></html>`,
          { "content-type": "text/html; charset=utf-8" },
          url,
        );
      }
      return response(200, rssXml("The Verge"), { "content-type": "application/rss+xml" }, url);
    },
  };
}

/** Підставна модель дайджесту: групує записи за порядком, без ключів і мережі. */
export function mockNewsLlm(delayMs = 500): Llm {
  return {
    model: "demo",
    async generateJson({ prompt }) {
      await new Promise((r) => setTimeout(r, delayMs));
      const titles = [...prompt.matchAll(/^\[(\d+)\] (.+?) \(/gm)].map((m) => m[2] ?? "");
      const n = titles.length;
      const half = Math.ceil(n / 2);
      const point = (from: number, to: number) =>
        Array.from({ length: Math.max(0, to - from) }, (_, k) => ({
          text: `${titles[from + k] ?? ""}: the main takeaway of this story in one sentence.`,
          refs: [from + k + 1],
        }));
      return {
        headline: n > 0 ? `${titles[0]}.` : "",
        sections: [
          { title: "Tech", points: point(0, half) },
          { title: "Other", points: point(half, n) },
        ],
      };
    },
  };
}
