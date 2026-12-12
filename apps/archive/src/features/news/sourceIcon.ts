import {
  Globe,
  type Icon,
  Lightning,
  RedditLogo,
  Rss,
  TelegramLogo,
  YoutubeLogo,
} from "@phosphor-icons/react";

/** Іконка типу джерела новин. */
export function sourceIcon(type: string | undefined): Icon {
  switch (type) {
    case "rss":
      return Rss;
    case "youtube_channel":
      return YoutubeLogo;
    case "subreddit":
      return RedditLogo;
    case "hackernews":
      return Lightning;
    case "tg_channel":
      return TelegramLogo;
    default:
      return Globe;
  }
}
