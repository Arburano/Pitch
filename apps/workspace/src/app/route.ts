import { useEffect, useState } from "react";

export type Tab = "today" | "projects" | "notes" | "agent" | "review";
export type Route =
  | { tab: "today" }
  | { tab: "projects"; projectId?: string }
  | { tab: "notes" }
  | { tab: "agent" }
  | { tab: "review" };

/** `#/projects/<id>` → `{ tab: "projects", projectId }`. */
export function parseRoute(hash: string): Route {
  const [head, id] = hash.replace(/^#\/?/, "").split("/");
  switch (head) {
    case "projects":
      return id ? { tab: "projects", projectId: decodeURIComponent(id) } : { tab: "projects" };
    case "notes":
    case "agent":
    case "review":
      return { tab: head };
    default:
      return { tab: "today" };
  }
}

export function href(route: Route): string {
  switch (route.tab) {
    case "today":
      return "#/";
    case "projects":
      return route.projectId ? `#/projects/${encodeURIComponent(route.projectId)}` : "#/projects";
    default:
      return `#/${route.tab}`;
  }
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
