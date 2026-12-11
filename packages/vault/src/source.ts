import type { Json } from "./item";

/** Джерело новин і пошуку: погляд на `sources/<id>.json` (schemas/source.schema.json). */
export class Source {
  /** Типи, які News читає без ключів (docs/discovery.md). */
  static readonly readable = new Set([
    "rss",
    "site",
    "youtube_channel",
    "subreddit",
    "hackernews",
    "tg_channel",
  ]);

  constructor(readonly json: Json) {}

  get id(): string {
    return this.json.id as string;
  }
  /** `rss`, `youtube_channel`, `subreddit`, `hackernews`, `tg_channel`, … */
  get type(): string {
    return this.json.type as string;
  }
  get handle(): string {
    return this.json.handle as string;
  }
  get about(): string {
    return typeof this.json.about === "string" ? this.json.about : "";
  }
  /** `off`, `daily`, `weekly`. Усе, крім `off`, показується в News. */
  get watch(): string {
    return typeof this.json.watch === "string" ? this.json.watch : "off";
  }
  get enabled(): boolean {
    return this.watch !== "off";
  }
  get name(): string {
    const n = typeof this.json.name === "string" ? this.json.name.trim() : "";
    if (n !== "") return n;
    switch (this.type) {
      case "subreddit":
        return `r/${this.handle}`;
      case "hackernews":
        return "Hacker News";
      case "tg_channel":
        return `@${this.handle}`;
      case "youtube_channel":
        return `YouTube · ${this.handle}`;
      default:
        return URL.canParse(this.handle)
          ? new URL(this.handle).hostname.replace("www.", "")
          : this.handle;
    }
  }
}
