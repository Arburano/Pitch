import type { MessageKey } from "../../i18n";

/** Short localized reason for a stored provider error message. */
export function sourceErrorKey(message: string): MessageKey {
  if (/budget used up|too many requests|HTTP 429/i.test(message)) return "news.err.rate";
  if (/HTTP 40[34]|HTTP 410/.test(message)) return "news.err.notFound";
  if (/not a feed|no rss or atom/i.test(message)) return "news.err.notFeed";
  return "news.err.network";
}
