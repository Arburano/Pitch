import type { AgentLanguage, TraceRef } from "./types";

/** Українська множина: 1 нотатку, 2 нотатки, 5 нотаток. */
export function ukPlural(n: number, forms: readonly [string, string, string]): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const LIST_KEYS = ["items", "results", "hits", "tasks", "notes", "projects", "entries"] as const;
const TODAY_KEYS = ["overdue", "today", "noDate", "done"] as const;

/** Скільки записів повернула команда (масив або відомі поля-списки); null — не список. */
export function countOf(output: unknown): number | null {
  if (Array.isArray(output)) return output.length;
  const o = obj(output);
  for (const k of LIST_KEYS) if (Array.isArray(o[k])) return (o[k] as unknown[]).length;
  if (TODAY_KEYS.every((k) => Array.isArray(o[k]))) {
    return TODAY_KEYS.reduce((n, k) => n + (o[k] as unknown[]).length, 0);
  }
  return null;
}

type Noun = { uk: readonly [string, string, string]; en: readonly [string, string] };
const NOUNS: Record<string, Noun> = {
  note: { uk: ["нотатку", "нотатки", "нотаток"], en: ["note", "notes"] },
  task: { uk: ["задачу", "задачі", "задач"], en: ["task", "tasks"] },
  project: { uk: ["проєкт", "проєкти", "проєктів"], en: ["project", "projects"] },
  entry: { uk: ["запис", "записи", "записів"], en: ["record", "records"] },
  file: { uk: ["файл", "файли", "файлів"], en: ["file", "files"] },
};

const nounFor = (command: string): keyof typeof NOUNS => {
  if (command.startsWith("notes.")) return "note";
  if (command.startsWith("files.")) return "file";
  if (command.startsWith("ws.project.")) return "project";
  if (command === "ws.today" || command.startsWith("ws.task.")) return "task";
  return "entry";
};

const counted = (lang: AgentLanguage, noun: Noun, n: number) =>
  lang === "uk" ? `${n} ${ukPlural(n, noun.uk)}` : `${n} ${n === 1 ? noun.en[0] : noun.en[1]}`;

/** Короткий опис зміни з входу пропозиції: назва задачі, нотатки чи проєкту. */
export function subjectOf(input: unknown): string | null {
  const o = obj(input);
  for (const k of ["title", "name", "text", "path", "query"]) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 80);
  }
  return null;
}

export function toolLabel(
  lang: AgentLanguage,
  command: string,
  status: "done" | "proposed" | "error" | "refused",
  extra: { count?: number | null; subject?: string | null } = {},
): string {
  const uk = lang === "uk";
  const subject = extra.subject ? (uk ? ` «${extra.subject}»` : ` "${extra.subject}"`) : "";
  switch (status) {
    case "proposed":
      return uk ? `Запропонував: ${command}${subject}` : `Proposed: ${command}${subject}`;
    case "error":
      return uk ? `Не вдалося: ${command}` : `Failed: ${command}`;
    case "refused":
      return uk ? `Інструмент недоступний: ${command}` : `Tool not available: ${command}`;
    case "done": {
      const n = extra.count;
      if (n == null) return uk ? `Виконав ${command}` : `Ran ${command}`;
      const noun = NOUNS[nounFor(command)] as Noun;
      if (command === "notes.search" || command === "files.search")
        return uk ? `Знайшов ${counted(lang, noun, n)}` : `Found ${counted(lang, noun, n)}`;
      if (noun === NOUNS.entry)
        return uk ? `Прочитав ${counted(lang, noun, n)}` : `Read ${counted(lang, noun, n)}`;
      return uk
        ? `Переглянув ${counted(lang, noun, n)}`
        : `Looked through ${counted(lang, noun, n)}`;
    }
  }
}

export const askLabel = (lang: AgentLanguage) =>
  lang === "uk" ? "Поставив питання" : "Asked a question";

export const limitLabel = (lang: AgentLanguage) =>
  lang === "uk"
    ? "Зупинився: забагато кроків за одну відповідь"
    : "Stopped: too many steps for one reply";

export const limitReply = (lang: AgentLanguage) =>
  lang === "uk"
    ? "Я зупинився, бо запит потребує забагато кроків. Уточніть, що саме зробити."
    : "I stopped because this needs too many steps. Tell me more precisely what to do.";

/** Посилання для чипів під рядком активності (нотатки, задачі, проєкти). */
export function refsOf(command: string, output: unknown, max = 10): TraceRef[] {
  const items: unknown[] = Array.isArray(output)
    ? output
    : Array.isArray(obj(output).hits)
      ? (obj(output).hits as unknown[])
      : command === "notes.get" || command === "ws.task.get" || command === "ws.project.get"
        ? [output]
        : TODAY_KEYS.flatMap((k) =>
            Array.isArray(obj(output)[k]) ? (obj(output)[k] as unknown[]) : [],
          );
  const refs: TraceRef[] = [];
  for (const raw of items) {
    const o = obj(raw);
    if (command.startsWith("notes.") && typeof o.path === "string") {
      refs.push({
        kind: "note",
        ref: o.path,
        title: typeof o.title === "string" ? o.title : o.path,
      });
    } else if (command.startsWith("ws.project.") && typeof o.id === "string") {
      refs.push({ kind: "project", ref: o.id, title: typeof o.name === "string" ? o.name : o.id });
    } else if (
      command.startsWith("ws.") &&
      typeof o.id === "string" &&
      typeof o.title === "string"
    ) {
      refs.push({ kind: "task", ref: o.id, title: o.title });
    }
    if (refs.length >= max) break;
  }
  return refs;
}
