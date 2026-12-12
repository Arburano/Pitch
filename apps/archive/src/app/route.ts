import { useEffect, useState } from "react";
import type { ListId } from "../shared/lists";

export type Route =
  | { tab: "inbox" }
  | { tab: "news"; view?: "sources" }
  | { tab: "search" }
  | { tab: "topics"; list?: ListId }
  | { tab: "settings"; view?: "backup-topics" }
  | { tab: "trash" }
  | { tab: "item"; id: string };

/** `#/topics/list/bookmarks` → `{ tab: "topics", list: "bookmarks" }`. */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  switch (parts[0]) {
    case "news":
      return parts[1] === "sources" ? { tab: "news", view: "sources" } : { tab: "news" };
    case "search":
      return { tab: "search" };
    case "settings":
      return parts[1] === "backup-topics"
        ? { tab: "settings", view: "backup-topics" }
        : { tab: "settings" };
    case "trash":
      return { tab: "trash" };
    case "item":
      return parts[1] ? { tab: "item", id: parts[1] } : { tab: "inbox" };
    case "topics": {
      const list = parts[1] === "list" ? parts.slice(2).join("/") : "";
      if (list === "bookmarks" || list === "all" || list === "none") return { tab: "topics", list };
      if (list.startsWith("topic:")) return { tab: "topics", list: list as ListId };
      return { tab: "topics" };
    }
    default:
      return { tab: "inbox" };
  }
}

export function href(route: Route): string {
  if (route.tab === "item") return `#/item/${encodeURIComponent(route.id)}`;
  if (route.tab === "news" && route.view) return `#/news/${route.view}`;
  if (route.tab === "settings" && route.view) return `#/settings/${route.view}`;
  if (route.tab === "topics" && route.list)
    return `#/topics/list/${encodeURIComponent(route.list)}`;
  return route.tab === "inbox" ? "#/" : `#/${route.tab}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(globalThis.location?.hash ?? ""));
  useEffect(() => {
    const on = () => setRoute(parseRoute(location.hash));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function go(route: Route): void {
  location.hash = href(route);
}

/** Назад до попередньої вкладки; без історії (відкрито за прямим посиланням) — у «Вхідні». */
export function back(): void {
  if (history.length > 1) history.back();
  else go({ tab: "inbox" });
}
