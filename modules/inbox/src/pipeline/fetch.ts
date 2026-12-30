import {
  type BadResponse,
  DESKTOP_USER_AGENT,
  DownloadFailed,
  extractInstagramEmbed,
  type FetchedPage,
  instagramEmbed,
  type PageFetcher,
  ProviderError,
  pageToMarkdown,
  parseYoutubePost,
  readable,
  youtubePostMarkdown,
  youtubePostTitle,
} from "@study/providers";
import {
  type FetchedFile,
  type Item,
  type ItemEntry,
  join,
  type Vault,
  type VaultFs,
  youtubePostId,
} from "@study/vault";
import { fetchedBody } from "./enrich";
import { MeteredNetwork, type StepPlan, type StepRunner } from "./stepQueue";
import { usesYtDlp } from "./ytdlp";

/** Скільки картинок поста зберігати (як `maxPostImages` у Flutter). */
const MAX_POST_IMAGES = 20;

/** Що повернув завантажувач відео (yt-dlp): файли вже в тимчасовій теці, метадані розібрані. */
export interface VideoFetch {
  files: FetchedFile[];
  /** `content.md`: назва, автор, опис. */
  content: string;
  /** Обрізаний `info.json` yt-dlp → `source.info.json`. */
  info: Record<string, unknown>;
  source: {
    title?: string;
    author?: string;
    publishedAt?: string;
    durationSec?: number;
    language?: string;
  };
  hasVideo: boolean;
  /** Вид запису, якщо він не «відео» (подкаст, SoundCloud: лише звук). */
  kind?: "audio";
  /** Запис збережено, але не повністю (відео завелике) → `errors.fetch` при `done`. */
  warning?: string;
}

/**
 * yt-dlp за інтерфейсом; реалізація — `YtDlpDownloader` поверх плагіна `lifeos-ytdlp` (ПК і Android). Кидає `DownloadFailed` (з `noVideo`, якщо відео на сторінці немає).
 */
export interface VideoDownloader {
  readonly available: boolean;
  isMetered(): Promise<boolean>;
  fetch(
    url: string,
    stagingDir: string,
    opts: { withVideo: boolean; onProgress?: (percent: number) => void },
  ): Promise<VideoFetch>;
}

export type VideoMode = "always" | "wifi" | "off";

/** Чи каже завантажений `content.md` щось понад назву (стіна входу, прочитана як сторінка, дає лише `# Instagram`). */
export function hasFetchedText(markdown: string): boolean {
  const title = (markdown.split("\n")[0] ?? "").replace("# ", "").trim();
  const words = fetchedBody(markdown)
    .split("\n")
    .filter((l) => l.trim() !== title)
    .join(" ")
    .split(/\s+/)
    // Any letter or digit, not only ASCII `\w`: a Cyrillic-only page has text too.
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words.length >= 3;
}

/** Запис-посилання, завантаження якого нічого не дало. */
export function gotNothing(entry: ItemEntry): boolean {
  return (
    entry.item.url !== undefined &&
    !hasFetchedText(entry.fetched) &&
    !entry.item.media.some((m) => m.fetched)
  );
}

export const INSTAGRAM_SIGN_IN = "Instagram did not show this post without login";

const IMAGE_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

/**
 * Крок `fetch`: завантажує те, на що веде збережене посилання (Share-Archive docs/ingestion.md).
 * Відео, ріли й пости з медіа → `VideoDownloader`; інші сторінки (і пости без відео) → `PageFetcher`.
 * Файли спершу лягають у `Inbox/.cache/staging/<id>/` (Syncthing її ігнорує), потім vault переносить їх у запис.
 */
export class FetchRunner implements StepRunner {
  readonly step = "fetch";
  /** Завантаження публічних сторінок не надсилає нічого приватного в AI-сервіси. */
  readonly skipsPrivate = false;
  readonly marksRunning = true;
  private metered = false;

  constructor(
    private readonly opts: {
      vault: Vault;
      fs: VaultFs;
      pages: PageFetcher;
      videos?: VideoDownloader;
      videoMode?: VideoMode;
      /** Записи, які користувач попросив завантажити зараз, навіть на мобільних даних. */
      forced?: ReadonlySet<string>;
      onProgress?: (itemId: string, percent: number) => void;
      clock?: () => Date;
    },
  ) {}

  private get videoMode(): VideoMode {
    return this.opts.videoMode ?? "wifi";
  }

  async prepare(): Promise<void> {
    const v = this.opts.videos;
    if (!v?.available || this.videoMode !== "wifi") return;
    try {
      this.metered = await v.isMetered();
    } catch {
      this.metered = false;
    }
  }

  /** Чи чекає запис Wi-Fi для відео. */
  waitsForWifi(item: Item): boolean {
    const url = item.url;
    return (
      url !== undefined &&
      URL.canParse(url) &&
      this.metered &&
      !item.skipVideo &&
      !this.opts.forced?.has(item.id) &&
      this.opts.videos?.available === true &&
      usesYtDlp(new URL(url))
    );
  }

  plan(entry: ItemEntry): StepPlan {
    const url = entry.item.url;
    if (!url || !/^https?:/.test(url) || !URL.canParse(url)) return { kind: "skip" };
    if (this.waitsForWifi(entry.item)) {
      const now = (this.opts.clock ?? (() => new Date()))();
      return { kind: "wait", until: new Date(now.getTime() + 15 * 60_000) };
    }
    return { kind: "run" };
  }

  async run(entry: ItemEntry): Promise<void> {
    const { fs, vault } = this.opts;
    const item = entry.item;
    const url = item.url ?? "";
    const dir = join(vault.root, ".cache", "staging", item.id);
    await fs.remove(dir, { recursive: true });
    await fs.mkdir(dir);
    try {
      if (youtubePostId(new URL(url))) {
        await this.saveYoutubePost(item, url, dir);
        return;
      }
      const videos = this.opts.videos;
      if (videos?.available && usesYtDlp(new URL(url))) {
        if (this.waitsForWifi(item)) throw new MeteredNetwork();
        try {
          const forced = this.opts.forced?.has(item.id) ?? false;
          const v = await videos.fetch(url, dir, {
            // «Завантажити відео» в записі перекриває «Ніколи» і «Не завантажувати».
            withVideo: forced || (this.videoMode !== "off" && !item.skipVideo),
            ...(this.opts.onProgress
              ? { onProgress: (p: number) => this.opts.onProgress?.(item.id, p) }
              : {}),
          });
          await vault.saveFetched(item.id, {
            files: v.files,
            content: v.content,
            info: v.info,
            source: v.source,
            ...(v.kind
              ? { kind: v.kind }
              : v.hasVideo || v.source.durationSec !== undefined
                ? { kind: "video" }
                : {}),
          });
          if (v.warning) await vault.setStep(item.id, this.step, "done", { error: v.warning });
          return;
        } catch (e) {
          // Фото-пости й текстові твіти не мають відео: читаємо сторінку.
          if (!(e instanceof DownloadFailed && e.noVideo)) throw e;
        }
      }
      await this.savePage(item, url, dir);
    } finally {
      await fs.remove(dir, { recursive: true });
    }
  }

  /** Сторінка за URL; для постів Instagram — embed, якщо сам пост показує стіну входу. */
  private async page(url: string): Promise<FetchedPage> {
    const { pages } = this.opts;
    let page: FetchedPage | null = null;
    let error: ProviderError | null = null;
    try {
      page = await pages.fetch(url);
    } catch (e) {
      if (!(e instanceof ProviderError) || e.kind !== "bad_response") throw e;
      error = e as BadResponse;
    }
    const embed = instagramEmbed(url);
    if (embed && (!page || !readable(page))) {
      try {
        const { html, finalUrl } = await pages.fetchHtml(embed);
        const post = extractInstagramEmbed(html, finalUrl);
        if (readable(post)) return post;
      } catch (e) {
        if (!(e instanceof ProviderError) || e.kind !== "bad_response") throw e;
        error = e;
      }
      throw new DownloadFailed(`${INSTAGRAM_SIGN_IN}${error ? ` (${error.message})` : ""}`);
    }
    if (!page) throw error ?? new DownloadFailed("Nothing at this link");
    if (!readable(page)) throw new DownloadFailed("Nothing readable at this link");
    return page;
  }

  /** Пост спільноти YouTube: текст, картинки, прикріплене відео чи опитування. */
  private async saveYoutubePost(item: Item, url: string, dir: string): Promise<void> {
    // Без відповіді на cookie YouTube (у ЄС) показує сторінку згоди замість поста; `SOCS=CAI` —
    // те, що ставить yt-dlp. Cookie губиться при переході між хостами, тому одразу www і з
    // настільним User-Agent: мобільний YouTube перекидає на m.youtube.com.
    const address = new URL(url);
    address.protocol = "https:";
    address.hostname = "www.youtube.com";
    const { html, finalUrl } = await this.opts.pages.fetchHtml(address.href, {
      Cookie: "SOCS=CAI",
      "User-Agent": DESKTOP_USER_AGENT,
    });
    const post = parseYoutubePost(html);
    if (!post) {
      throw new DownloadFailed(
        new URL(finalUrl).hostname.startsWith("consent.")
          ? "YouTube asked for cookie consent instead of the post"
          : "No post at this link (removed or private)",
      );
    }
    const files: FetchedFile[] = [];
    for (const [i, image] of post.images.slice(0, MAX_POST_IMAGES).entries()) {
      const img = await this.opts.pages.downloadImage(image);
      if (!img) continue;
      const ext = IMAGE_EXT[img.mime] ?? ".jpg";
      const path = join(dir, `image${i}${ext}`);
      await this.opts.fs.writeBytes(path, img.bytes);
      const n = post.images.length > 1 ? String(i + 1) : "";
      files.push({ path, name: `image${n}${ext}`, role: "image", mime: img.mime });
    }
    const title = youtubePostTitle(post);
    const info: Record<string, unknown> = { url, title, images: post.images.length };
    if (post.author) info.author = post.author;
    if (post.text) info.description = post.text;
    if (post.published) info.published = post.published;
    if (post.videoId) info.videoId = post.videoId;
    const source: Record<string, unknown> = { title };
    if (post.author) source.author = post.author;
    await this.opts.vault.saveFetched(item.id, {
      files,
      content: youtubePostMarkdown(post),
      info,
      source,
      kind: "post",
    });
  }

  private async savePage(item: Item, url: string, dir: string): Promise<void> {
    const page = await this.page(url);
    // Картинка поста — це вміст (мудборд); картинка сторінки — прев'ю.
    const isPost = instagramEmbed(url) !== null;
    const files: FetchedFile[] = [];
    if (page.imageUrl) {
      const img = await this.opts.pages.downloadImage(page.imageUrl);
      if (img) {
        const ext = IMAGE_EXT[img.mime] ?? ".jpg";
        const path = join(dir, `thumb${ext}`);
        await this.opts.fs.writeBytes(path, img.bytes);
        files.push({
          path,
          name: isPost ? `image${ext}` : `thumb${ext}`,
          role: isPost ? "image" : "thumbnail",
          mime: img.mime,
        });
      }
    }
    const info: Record<string, unknown> = { url: page.url };
    for (const k of ["title", "description", "siteName", "author"] as const)
      if (page[k]) info[k] = page[k];
    if (page.publishedAt) info.publishedAt = page.publishedAt.toISOString();
    if (page.imageUrl) info.image = page.imageUrl;
    const source: Record<string, unknown> = {};
    if (page.title) source.title = page.title;
    if (page.author) source.author = page.author;
    if (page.publishedAt) source.publishedAt = page.publishedAt.toISOString();
    // Голе посилання на читабельну сторінку — це стаття.
    const kind = isPost
      ? "post"
      : item.kind === "link" && page.text.length >= 500
        ? "article"
        : undefined;
    await this.opts.vault.saveFetched(item.id, {
      files,
      content: pageToMarkdown(page),
      info,
      source,
      ...(kind ? { kind } : {}),
    });
  }
}
