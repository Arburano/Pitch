import type { uk } from "./uk";

export const en: Record<keyof typeof uk, string> = {
  "app.name": "Archive",
  "nav.label": "Sections",
  "nav.inbox": "Inbox",
  "inbox.title": "Inbox",
  "inbox.meta": "{count} items",
  "inbox.capture.placeholder": "Link or text…",
  "inbox.capture.save": "Save",
  "inbox.capture.duplicate": "This link is already in the archive",
  "inbox.empty.title": "The archive is empty",
  "inbox.empty.description": "Share a link from any app or paste it above.",
  "inbox.error": "Could not open the archive folder: {message}",
  "inbox.pending": "processing",
  "inbox.pinned": "pinned",
  "day.today": "Today",
  "day.yesterday": "Yesterday",
  "mock.banner": "Demo data in the browser. The real archive opens in the app.",
};
