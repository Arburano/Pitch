import { DATE_RE, isValidDate } from "@study/workspace-module";
import { useEffect, useState } from "react";

export type Tab = "today" | "projects" | "notes" | "agent" | "review";

/** Екран вкладки «Нотатки»: домівка, папка, нотатка (читання / редактор), пошук, кошик. */
export type NotesView =
  | { view: "folder"; folder: string }
  | { view: "note"; path: string; edit?: boolean }
  | { view: "search"; q?: string; tag?: string }
  | { view: "trash" };

/** Вигляд вкладки «Сьогодні»: список (типово), план дня (W8e), шаблон дня або цілі. */
export type TodayView = "plan" | "template" | "goals";

export type Route =
  | { tab: "today"; view?: TodayView }
  | { tab: "projects"; projectId?: string }
  | { tab: "notes"; notes?: NotesView }
  | { tab: "agent"; threadId?: string; view?: "proposals" }
  /** `view: "day"` — «Звіт дня» за годинами (W8j); без `date` — сьогодні. */
  | { tab: "review"; view?: "day"; date?: string };

function parseNotes(rest: string[], query: URLSearchParams): Route {
  const [kind, raw] = rest;
  const arg = raw === undefined ? undefined : safeDecode(raw);
  switch (kind) {
    case "folder":
      return arg ? { tab: "notes", notes: { view: "folder", folder: arg } } : { tab: "notes" };
    case "note":
    case "edit":
      if (!arg) return { tab: "notes" };
      return {
        tab: "notes",
        notes:
          kind === "edit" ? { view: "note", path: arg, edit: true } : { view: "note", path: arg },
      };
    case "search": {
      const q = query.get("q") ?? undefined;
      const tag = query.get("tag") ?? undefined;
      return {
        tab: "notes",
        notes: { view: "search", ...(q ? { q } : {}), ...(tag ? { tag } : {}) },
      };
    }
    case "trash":
      return { tab: "notes", notes: { view: "trash" } };
    default:
      return { tab: "notes" };
  }
}

function safeDecode(s: string): string | undefined {
  try {
    return decodeURIComponent(s);
  } catch {
    return undefined;
  }
}

/** `#/projects/<id>` → `{ tab: "projects", projectId }`; `#/notes/note/<шлях>` → нотатка. */
export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "");
  const qi = raw.indexOf("?");
  const path = qi < 0 ? raw : raw.slice(0, qi);
  const query = new URLSearchParams(qi < 0 ? "" : raw.slice(qi + 1));
  const [head, ...rest] = path.split("/");
  switch (head) {
    case "projects": {
      const id = rest[0] ? safeDecode(rest[0]) : undefined;
      return id ? { tab: "projects", projectId: id } : { tab: "projects" };
    }
    case "notes":
      return parseNotes(rest, query);
    case "agent": {
      if (rest[0] === "proposals") return { tab: "agent", view: "proposals" };
      const id = rest[0] === "t" && rest[1] ? safeDecode(rest[1]) : undefined;
      return id ? { tab: "agent", threadId: id } : { tab: "agent" };
    }
    case "review": {
      if (rest[0] !== "day") return { tab: "review" };
      const date = rest[1] ?? "";
      return DATE_RE.test(date) && isValidDate(date)
        ? { tab: "review", view: "day", date }
        : { tab: "review", view: "day" };
    }
    case "goals":
      return { tab: "today", view: "goals" };
    case "plan":
      return { tab: "today", view: rest[0] === "template" ? "template" : "plan" };
    default:
      return { tab: "today" };
  }
}

function notesHref(v: NotesView | undefined): string {
  if (!v) return "#/notes";
  switch (v.view) {
    case "folder":
      return `#/notes/folder/${encodeURIComponent(v.folder)}`;
    case "note":
      return `#/notes/${v.edit ? "edit" : "note"}/${encodeURIComponent(v.path)}`;
    case "search": {
      const q = new URLSearchParams();
      if (v.q) q.set("q", v.q);
      if (v.tag) q.set("tag", v.tag);
      const s = q.toString();
      return s ? `#/notes/search?${s}` : "#/notes/search";
    }
    case "trash":
      return "#/notes/trash";
  }
}

export function href(route: Route): string {
  switch (route.tab) {
    case "today":
      return route.view === "plan"
        ? "#/plan"
        : route.view === "template"
          ? "#/plan/template"
          : route.view === "goals"
            ? "#/goals"
            : "#/";
    case "projects":
      return route.projectId ? `#/projects/${encodeURIComponent(route.projectId)}` : "#/projects";
    case "notes":
      return notesHref(route.notes);
    case "agent":
      if (route.view === "proposals") return "#/agent/proposals";
      return route.threadId ? `#/agent/t/${encodeURIComponent(route.threadId)}` : "#/agent";
    default:
      if (route.view !== "day") return "#/review";
      return route.date ? `#/review/day/${route.date}` : "#/review/day";
  }
}

/**
 * Новий екран відкривається згори, а не там, де прокрутили попередній. Запис історії позначається,
 * тож «Назад» (запис уже з позначкою) лишає позицію, яку відновлює браузер.
 */
function startAtTop() {
  if ((history.state as { seen?: boolean } | null)?.seen) return;
  history.replaceState({ ...history.state, seen: true }, "");
  scrollTo(0, 0);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(globalThis.location?.hash ?? ""));
  useEffect(() => {
    const on = () => {
      startAtTop();
      setRoute(parseRoute(location.hash));
    };
    startAtTop();
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function go(route: Route, opts?: { replace?: boolean }): void {
  const next = href(route);
  if (opts?.replace) {
    history.replaceState(history.state, "", next);
    dispatchEvent(new HashChangeEvent("hashchange"));
  } else location.hash = next;
}

/** Перейти до нотатки, папки чи пошуку вкладки «Нотатки». */
export const goNotes = (notes?: NotesView, opts?: { replace?: boolean }) =>
  go(notes ? { tab: "notes", notes } : { tab: "notes" }, opts);
