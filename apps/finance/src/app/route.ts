import { useEffect, useState } from "react";

export type Kind = "expense" | "income";
export type Route = { tab: "overview" } | { tab: "operations"; kind: Kind };

/** `#/operations/income` → `{ tab: "operations", kind: "income" }`. */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "operations") {
    return { tab: "operations", kind: parts[1] === "income" ? "income" : "expense" };
  }
  return { tab: "overview" };
}

export function href(route: Route): string {
  if (route.tab === "operations") {
    return route.kind === "income" ? "#/operations/income" : "#/operations";
  }
  return "#/";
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
