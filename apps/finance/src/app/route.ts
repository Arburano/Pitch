import { useEffect, useState } from "react";

export type Kind = "expense" | "income";
export type AnalyticsView = "structure" | "dynamics" | "summary";
export type BudgetView = "month" | "history";
export type Route =
  | { tab: "overview" }
  | { tab: "operations"; kind: Kind }
  | { tab: "analytics"; view: AnalyticsView }
  | { tab: "budget"; view: BudgetView }
  | { tab: "subs" }
  | { tab: "savings" };

const ANALYTICS: readonly AnalyticsView[] = ["structure", "dynamics", "summary"];

/** `#/operations/income` → `{ tab: "operations", kind: "income" }`. */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "operations") {
    return { tab: "operations", kind: parts[1] === "income" ? "income" : "expense" };
  }
  if (parts[0] === "analytics") {
    const view = ANALYTICS.find((v) => v === parts[1]) ?? "structure";
    return { tab: "analytics", view };
  }
  if (parts[0] === "budget") {
    return { tab: "budget", view: parts[1] === "history" ? "history" : "month" };
  }
  if (parts[0] === "subs") return { tab: "subs" };
  if (parts[0] === "savings") return { tab: "savings" };
  return { tab: "overview" };
}

export function href(route: Route): string {
  switch (route.tab) {
    case "operations":
      return route.kind === "income" ? "#/operations/income" : "#/operations";
    case "analytics":
      return route.view === "structure" ? "#/analytics" : `#/analytics/${route.view}`;
    case "budget":
      return route.view === "history" ? "#/budget/history" : "#/budget";
    case "subs":
      return "#/subs";
    case "savings":
      return "#/savings";
    default:
      return "#/";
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
