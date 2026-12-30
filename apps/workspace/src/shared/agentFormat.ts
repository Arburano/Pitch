import type { Message, ProposalView, TraceEntry } from "@study/agent-module";
import { linkKey } from "./notesFormat";

/** Команди пропозицій, які «Змінити» відкриває у звичайному редакторі. */
export const EDITABLE_COMMANDS = ["ws.task.add", "notes.create"] as const;
export type EditableCommand = (typeof EDITABLE_COMMANDS)[number];

export const isEditable = (p: Pick<ProposalView, "command">): p is { command: EditableCommand } =>
  (EDITABLE_COMMANDS as readonly string[]).includes(p.command);

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Назва розмови з першого рядка повідомлення (≤ 60 символів). */
export function threadTitleFrom(text: string, fallback: string): string {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  if (!line) return fallback;
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}

/**
 * Назва нотатки з тексту: перший непорожній рядок без markdown-позначок і символів, заборонених
 * в іменах файлів; ≤ 80 символів.
 */
export function noteTitleFrom(text: string, fallback: string): string {
  const line =
    text
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? "";
  const clean = line
    .replace(/^[#>\-*+\d.\s]+/, "")
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
    .replace(/[*_`~]/g, "")
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return fallback;
  return clean.length > 80 ? clean.slice(0, 80).trim() : clean;
}

export type ProposalKind = "task" | "note" | "project" | "agent" | "change";

export interface ProposalLine {
  kind: ProposalKind;
  title: string;
  /** Деталі для рядка: проєкт / тека, дата, час, пріоритет. */
  details: string[];
}

/** Що змінює пропозиція — рядок картки (назва + деталі з входу команди). */
export function describeProposal(
  p: Pick<ProposalView, "command" | "input" | "summary">,
  projectNames: ReadonlyMap<string, string>,
  inboxLabel: string,
  minutes: (min: number) => string = (min) => `${min} min`,
): ProposalLine {
  const i = obj(p.input);
  if (p.command.startsWith("ws.task.")) {
    const details: string[] = [];
    if (p.command === "ws.task.add") {
      const pid = str(i.projectId);
      details.push(pid ? (projectNames.get(pid) ?? pid) : inboxLabel);
    }
    if (str(i.dueDate)) details.push(str(i.dueDate));
    if (str(i.dueTime)) details.push(str(i.dueTime));
    if (typeof i.priority === "number" && i.priority < 4) details.push(`P${i.priority}`);
    if (typeof i.estimateMin === "number") details.push(`≈ ${minutes(i.estimateMin)}`);
    return { kind: "task", title: str(i.title) || p.summary, details };
  }
  if (p.command.startsWith("notes.")) {
    const folder = str(i.folder);
    return {
      kind: "note",
      title: str(i.title) || str(i.path) || p.summary,
      details: p.command === "notes.create" ? [folder || "/"] : [],
    };
  }
  if (p.command.startsWith("ws.project.")) {
    return { kind: "project", title: str(i.name) || p.summary, details: [] };
  }
  if (p.command === "connectors.call") {
    // Власник має бачити, що саме піде назовні: програма, інструмент і всі аргументи.
    return {
      kind: "change",
      title: `${str(i.connector)} → ${str(i.tool)}`,
      details: [str(i.argsJson)],
    };
  }
  if (p.command.startsWith("ws.agent.")) {
    return {
      kind: "agent",
      title: str(i.name) || p.summary,
      details: str(i.role) ? [str(i.role)] : [],
    };
  }
  return { kind: "change", title: p.summary, details: [] };
}

/** Тип картки за складом пропозицій: усі задачі, усі нотатки чи різне. */
export function groupKind(ps: ReadonlyArray<Pick<ProposalView, "command">>): ProposalKind {
  const kinds = new Set(
    ps.map((p) =>
      p.command.startsWith("ws.task.")
        ? "task"
        : p.command.startsWith("notes.")
          ? "note"
          : p.command.startsWith("ws.project.")
            ? "project"
            : p.command.startsWith("ws.agent.")
              ? "agent"
              : "change",
    ),
  );
  return kinds.size === 1 ? ([...kinds][0] as ProposalKind) : "change";
}

/** Пропозиції відповіді в порядку `proposalIds` (невідомі id пропускаються). */
export function proposalsOf(m: Pick<Message, "proposalIds">, all: readonly ProposalView[]) {
  const byId = new Map(all.map((p) => [p.id, p]));
  return m.proposalIds.map((id) => byId.get(id)).filter((p): p is ProposalView => !!p);
}

/** Відповідь-помилка (квота, мережа, немає ключа) — її рядок активності. */
export function errorOf(m: Pick<Message, "role" | "trace">) {
  if (m.role !== "assistant") return null;
  const e = m.trace.find((t) => t.kind === "error");
  return e?.kind === "error" ? e : null;
}

export type ToolTrace = Extract<TraceEntry, { kind: "tool" }>;

/**
 * Стан `[[посилання]]` у відповіді агента за списком нотаток: назва або шлях без `.md` → шляхи.
 * Одна → `ok`, кілька → `ambiguous`, немає → `broken`.
 */
export function wikiIndex(notes: ReadonlyArray<{ path: string; title: string }>) {
  const map = new Map<string, string[]>();
  const add = (key: string, path: string) => {
    const list = map.get(key) ?? [];
    if (!list.includes(path)) list.push(path);
    map.set(key, list);
  };
  for (const n of notes) {
    add(linkKey(n.title), n.path);
    add(linkKey(n.path), n.path);
  }
  return (target: string): string[] => map.get(linkKey(target)) ?? [];
}

/** Чи прокручено список до низу (із запасом), щоб нові повідомлення тримали низ. */
export const nearBottom = (scrollTop: number, clientHeight: number, scrollHeight: number) =>
  scrollHeight - (scrollTop + clientHeight) < 80;

/** Час HH:MM для «продовжимо о …» у місцевому поясі. */
export function clockOf(iso: string | undefined, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "uk" ? "uk-UA" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

/**
 * Коли оновлено список моделей: того ж дня — лише час (`{ today: true }`), інакше дата
 * («19 груд.» / «19 Dec»). Битий рядок — `null`.
 */
export function updatedOf(
  iso: string | null | undefined,
  locale: string,
  now: Date,
): { today: boolean; text: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const tag = locale === "uk" ? "uk-UA" : "en-GB";
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA").format(x);
  if (day(d) === day(now)) return { today: true, text: clockOf(iso, locale) ?? "" };
  return {
    today: false,
    text: new Intl.DateTimeFormat(tag, { day: "numeric", month: "short" }).format(d),
  };
}
