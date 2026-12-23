import type { RecentItem } from "./history";
import { usePlayerSource } from "./sourceStore";

/**
 * Відкрити недивлене в плеєрі. YouTube і посилання — одразу; локальний файл WebView не дає
 * відкрити за шляхом, тож повертає false: плеєр попросить вибрати його знову.
 */
export function openRecent(item: RecentItem): boolean {
  if (item.kind === "local") return false;
  const url = item.kind === "youtube" ? `https://www.youtube.com/watch?v=${item.ref}` : item.ref;
  if (!usePlayerSource.getState().setVideoUrl(url)) return false;
  usePlayerSource.getState().confirm();
  return true;
}
