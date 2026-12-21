import { DATE_RE, MONTH_RE } from "@study/finance-module";
import { useEffect, useState } from "react";

/** Вкладка Операцій; перекази — окремо, бо у витрати й доходи не входять. */
export type Kind = "expense" | "income" | "transfer";
const KINDS: readonly Kind[] = ["expense", "income", "transfer"];

/** Період: `month`, або `from`+`to`, або `all`; нічого — поточний місяць. */
export interface PeriodFilter {
  month?: string;
  from?: string;
  to?: string;
  all?: true;
}
/** Фільтр Операцій у маршруті: `#/operations?month=2026-11&category=…&q=кава`. */
export interface OpsFilter extends PeriodFilter {
  account?: string;
  /** Ключ категорії (`shared/ops.ts`): id, `none` або `<id>:own`. */
  category?: string;
  tag?: string;
  q?: string;
}
export interface AnalyticsFilter extends PeriodFilter {
  account?: string;
}
export type AnalyticsView = "structure" | "dynamics" | "summary";
export type BudgetView = "month" | "history";
/** Підекрани Налаштувань (F9). */
export const SETTINGS_SECTIONS = [
  "currency",
  "accounts",
  "categories",
  "notifications",
  "sync",
  "market",
  "export",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
export type Route =
  | { tab: "overview" }
  | { tab: "operations"; kind: Kind; filter?: OpsFilter }
  | { tab: "analytics"; view: AnalyticsView; filter?: AnalyticsFilter }
  | { tab: "budget"; view: BudgetView }
  | { tab: "subs" }
  | { tab: "savings" }
  | { tab: "settings"; section: SettingsSection | null };

const ANALYTICS: readonly AnalyticsView[] = ["structure", "dynamics", "summary"];

function readPeriod(q: URLSearchParams): PeriodFilter {
  const month = q.get("month") ?? "";
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  if (MONTH_RE.test(month)) return { month };
  if (DATE_RE.test(from) && DATE_RE.test(to) && from <= to) return { from, to };
  return q.get("period") === "all" ? { all: true } : {};
}

/** Непорожній фільтр → `{ filter }`; порожній — без ключа, щоб маршрути порівнювались просто. */
const withFilter = <T extends object>(filter: T) =>
  Object.keys(filter).length > 0 ? { filter } : {};

function readFilter(q: URLSearchParams, keys: readonly ("account" | "category" | "tag" | "q")[]) {
  const out: OpsFilter = readPeriod(q);
  for (const k of keys) {
    const v = q.get(k);
    if (v) out[k] = v;
  }
  return out;
}

function query(f: OpsFilter | undefined): string {
  if (!f) return "";
  const q = new URLSearchParams();
  for (const k of ["month", "from", "to", "account", "category", "tag", "q"] as const) {
    const v = f[k];
    if (v) q.set(k, v);
  }
  if (f.all) q.set("period", "all");
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** `#/operations/income` → `{ tab: "operations", kind: "income" }`. */
export function parseRoute(hash: string): Route {
  const [path = "", search = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/");
  const params = new URLSearchParams(search);
  if (parts[0] === "operations") {
    const kind = KINDS.find((k) => k === parts[1]) ?? "expense";
    return {
      tab: "operations",
      kind,
      ...withFilter(readFilter(params, ["account", "category", "tag", "q"])),
    };
  }
  if (parts[0] === "analytics") {
    const view = ANALYTICS.find((v) => v === parts[1]) ?? "structure";
    return { tab: "analytics", view, ...withFilter(readFilter(params, ["account"])) };
  }
  if (parts[0] === "budget") {
    return { tab: "budget", view: parts[1] === "history" ? "history" : "month" };
  }
  if (parts[0] === "subs") return { tab: "subs" };
  if (parts[0] === "savings") return { tab: "savings" };
  if (parts[0] === "settings") {
    return { tab: "settings", section: SETTINGS_SECTIONS.find((x) => x === parts[1]) ?? null };
  }
  return { tab: "overview" };
}

export function href(route: Route): string {
  switch (route.tab) {
    case "operations":
      return `#/operations${route.kind === "expense" ? "" : `/${route.kind}`}${query(route.filter)}`;
    case "analytics":
      return `#/analytics${route.view === "structure" ? "" : `/${route.view}`}${query(route.filter)}`;
    case "budget":
      return route.view === "history" ? "#/budget/history" : "#/budget";
    case "subs":
      return "#/subs";
    case "savings":
      return "#/savings";
    case "settings":
      return route.section ? `#/settings/${route.section}` : "#/settings";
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

/** Змінити фільтр на місці: «Назад» веде на попередній екран, а не через кожну зміну фільтра. */
export function replaceRoute(route: Route): void {
  history.replaceState(history.state, "", href(route));
  // replaceState не породжує hashchange — повідомляємо useRoute самі.
  dispatchEvent(new HashChangeEvent("hashchange"));
}
