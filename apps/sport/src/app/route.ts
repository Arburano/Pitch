import { useEffect, useState } from "react";

export type Tab = "train" | "plan" | "analytics" | "exercises" | "settings";
export type Route =
  | { tab: "train" }
  | { tab: "workout"; id: string }
  | { tab: "session" }
  | { tab: "finish" }
  | { tab: "plan"; dayId: string | null }
  | { tab: "analytics" }
  | { tab: "exercises" }
  | { tab: "settings" };

const ID = /^[\w-]{1,64}$/;

/** `#/plan/day/<id>` → `{ tab: "plan", dayId }`. */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/");
  const id = parts[1] && ID.test(parts[1]) ? parts[1] : null;
  switch (parts[0]) {
    case "workout":
      return id ? { tab: "workout", id } : { tab: "train" };
    case "session":
      return parts[1] === "finish" ? { tab: "finish" } : { tab: "session" };
    case "plan": {
      const day = parts[1] === "day" && parts[2] && ID.test(parts[2]) ? parts[2] : null;
      return { tab: "plan", dayId: day };
    }
    case "analytics":
      return { tab: "analytics" };
    case "exercises":
      return { tab: "exercises" };
    case "settings":
      return { tab: "settings" };
    default:
      return { tab: "train" };
  }
}

export function href(route: Route): string {
  switch (route.tab) {
    case "workout":
      return `#/workout/${route.id}`;
    case "session":
      return "#/session";
    case "finish":
      return "#/session/finish";
    case "plan":
      return route.dayId ? `#/plan/day/${route.dayId}` : "#/plan";
    case "analytics":
      return "#/analytics";
    case "exercises":
      return "#/exercises";
    case "settings":
      return "#/settings";
    default:
      return "#/";
  }
}

/** Вкладка нижньої панелі для маршруту. */
export function tabOf(route: Route): Tab {
  if (route.tab === "workout" || route.tab === "session" || route.tab === "finish") return "train";
  return route.tab;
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
