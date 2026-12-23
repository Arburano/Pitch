import { useEffect, useState } from "react";

export type Tab = "train" | "plan" | "analytics" | "exercises" | "body" | "settings";
export type AnalyticsView = "overview" | "exercises" | "muscles" | "records";
export const ANALYTICS_VIEWS: readonly AnalyticsView[] = [
  "overview",
  "exercises",
  "muscles",
  "records",
];

export type BodyView = "spine" | "posture" | "feet";
export const BODY_VIEWS: readonly BodyView[] = ["spine", "posture", "feet"];

export type Route =
  | { tab: "train" }
  | { tab: "workout"; id: string }
  | { tab: "session" }
  | { tab: "finish" }
  /** `planId` — не активний план (чернетка, архів); без нього — активний. */
  | { tab: "plan"; dayId: string | null; planId?: string }
  | { tab: "plan-new" }
  | { tab: "plan-template"; step: 1 | 2 }
  | { tab: "plan-import" }
  | { tab: "plan-starter"; id: string }
  /** `key` — вправа сегмента «Вправи» (null — найчастіша). */
  | { tab: "analytics"; view?: AnalyticsView; key?: string | null }
  /** `key` — відкрита картка вправи; `muscle` — фільтр групи. */
  | { tab: "exercises"; key?: string | null; muscle?: string | null }
  | { tab: "body"; view?: BodyView }
  | { tab: "settings" };

const ID = /^[\w-]{1,64}$/;
const MUSCLE = /^[a-z]{2,20}$/;

/** Ключ вправи з URL (`fedb:…`, `custom:…` закодовані): до 200 символів, без керівних. */
function exerciseKey(part: string | undefined): string | null {
  if (!part) return null;
  try {
    const key = decodeURIComponent(part);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: відкидаємо керівні символи
    return key.length >= 3 && key.length <= 200 && !/[\u0000-\u001f]/.test(key) ? key : null;
  } catch {
    return null;
  }
}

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
      if (parts[1] === "new") return { tab: "plan-new" };
      if (parts[1] === "import") return { tab: "plan-import" };
      if (parts[1] === "template") return { tab: "plan-template", step: parts[2] === "2" ? 2 : 1 };
      if (parts[1] === "starter")
        return parts[2] && ID.test(parts[2])
          ? { tab: "plan-starter", id: parts[2] }
          : { tab: "plan-new" };
      if (parts[1] === "p" && parts[2] && ID.test(parts[2])) {
        const day = parts[3] === "day" && parts[4] && ID.test(parts[4]) ? parts[4] : null;
        return { tab: "plan", dayId: day, planId: parts[2] };
      }
      const day = parts[1] === "day" && parts[2] && ID.test(parts[2]) ? parts[2] : null;
      return { tab: "plan", dayId: day };
    }
    case "analytics": {
      const view = ANALYTICS_VIEWS.find((v) => v === parts[1]) ?? "overview";
      const key = view === "exercises" ? exerciseKey(parts[2]) : null;
      return { tab: "analytics", view, key };
    }
    case "exercises":
      if (parts[1] === "muscle") {
        const m = parts[2] && MUSCLE.test(parts[2]) ? parts[2] : null;
        return { tab: "exercises", key: null, muscle: m };
      }
      return { tab: "exercises", key: exerciseKey(parts[1]), muscle: null };
    case "body":
      return { tab: "body", view: BODY_VIEWS.find((v) => v === parts[1]) ?? "spine" };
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
    case "plan": {
      const base = route.planId ? `#/plan/p/${route.planId}` : "#/plan";
      return route.dayId ? `${base}/day/${route.dayId}` : base;
    }
    case "plan-new":
      return "#/plan/new";
    case "plan-template":
      return route.step === 2 ? "#/plan/template/2" : "#/plan/template";
    case "plan-import":
      return "#/plan/import";
    case "plan-starter":
      return `#/plan/starter/${route.id}`;
    case "analytics": {
      const view = route.view ?? "overview";
      if (view === "overview") return "#/analytics";
      if (view === "exercises" && route.key)
        return `#/analytics/exercises/${encodeURIComponent(route.key)}`;
      return `#/analytics/${view}`;
    }
    case "exercises":
      if (route.key) return `#/exercises/${encodeURIComponent(route.key)}`;
      if (route.muscle) return `#/exercises/muscle/${route.muscle}`;
      return "#/exercises";
    case "body":
      return route.view && route.view !== "spine" ? `#/body/${route.view}` : "#/body";
    case "settings":
      return "#/settings";
    default:
      return "#/";
  }
}

/** Вкладка нижньої панелі для маршруту. */
export function tabOf(route: Route): Tab {
  if (route.tab === "workout" || route.tab === "session" || route.tab === "finish") return "train";
  if (route.tab.startsWith("plan")) return "plan";
  return route.tab as Tab;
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
