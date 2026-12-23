import {
  INBOX_KEY,
  MIRROR_FILE,
  type MirrorImportResult,
  type Project,
  parseMirror,
  type TaskView,
} from "@study/workspace-module";

/**
 * «Відновити задачі з файлів» (W8c2): після втрати бази (перевстановлення, новий пристрій без
 * синхронізації) задачі повертаються з `Задачі.md`. Модуль сам цього не вміє: імпорт пропускає
 * файли невідомих проєктів і рядки з невідомими `^ws-id`. Тут:
 *
 * 1. кожен `**​/Задачі.md` з `lifeos: tasks`; проєкт невідомий → шукається за текою
 *    (`notes_folder`), інакше створюється (`# Назва — задачі`, тека — тека файлу), і в front matter
 *    файлу записується новий id;
 * 2. рядки з `^ws-id`, яких немає в базі, стають новими задачами (назва, статус, пріоритет, термін,
 *    час, повтор, вкладеність); виконані / скасовані закриваються;
 * 3. `ws.mirror.import` — рядки без id стають задачами, файл переписується з бази (старі id
 *    замінюються новими, текст користувача лишається).
 *
 * Нічого не видаляє; повторний запуск не дублює задач (рядки вже з відомими id).
 */

export interface RestoreDeps {
  /** Команди `ws.*` і `ws.mirror.*` як користувач. */
  run<T>(id: string, input?: unknown): Promise<T>;
  /** Усі файли сховища нотаток відносно кореня (без прихованих тек). */
  listFiles(): Promise<string[]>;
  readFile(rel: string): Promise<string | null>;
  writeFile(rel: string, content: string): Promise<void>;
  taskExists(id: string): Promise<boolean>;
}

export interface RestoreReport {
  files: number;
  projectsCreated: string[];
  tasksRestored: number;
  /** Нові задачі з рядків без id (через імпорт). */
  tasksCreated: number;
  warnings: string[];
}

const dirOf = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");

/** Назва проєкту з першого заголовка `# Назва — задачі`, інакше — остання тека шляху. */
export function projectNameOf(content: string, rel: string): string {
  const m = /^# (.+?)(?: — задачі)?\s*$/m.exec(content);
  const fromHeading = m?.[1]?.trim();
  if (fromHeading) return fromHeading;
  const dir = dirOf(rel);
  return dir.slice(dir.lastIndexOf("/") + 1) || "Restored";
}

/** Замінити `project:` у front matter (решта байтів без змін). */
export function withProjectKey(content: string, key: string): string {
  const end = content.indexOf("\n---", 3);
  if (!content.startsWith("---") || end < 0) return content;
  const head = content.slice(0, end);
  const next = /^project:.*$/m.test(head)
    ? head.replace(/^project:.*$/m, `project: ${key}`)
    : `${head}\nproject: ${key}`;
  return next + content.slice(end);
}

export async function restoreFromFiles(deps: RestoreDeps): Promise<RestoreReport> {
  const report: RestoreReport = {
    files: 0,
    projectsCreated: [],
    tasksRestored: 0,
    tasksCreated: 0,
    warnings: [],
  };
  const files = (await deps.listFiles())
    .filter((p) => p === MIRROR_FILE || p.endsWith(`/${MIRROR_FILE}`))
    .sort();
  let projects = await deps.run<Project[]>("ws.project.list", { all: true });
  for (const rel of files) {
    let content = await deps.readFile(rel);
    if (content === null) continue;
    const parsed = parseMirror(content);
    if (!parsed.isMirror || !parsed.projectKey) continue;
    report.files++;
    const folder = dirOf(rel);
    let projectId: string | null = null;
    if (parsed.projectKey !== INBOX_KEY) {
      const known =
        projects.find((p) => p.id === parsed.projectKey) ??
        projects.find((p) => (p.notesFolder ?? "").toLowerCase() === folder.toLowerCase());
      if (known) projectId = known.id;
      else {
        const created = await deps.run<Project>("ws.project.add", {
          name: projectNameOf(content, rel),
          notesFolder: folder,
        });
        projects = [...projects, created];
        projectId = created.id;
        report.projectsCreated.push(created.name);
      }
      if (projectId !== parsed.projectKey) {
        content = withProjectKey(content, projectId);
        await deps.writeFile(rel, content);
      }
    }
    // Рядки з id, невідомими базі, — у порядку файлу, з вкладеністю за відступом.
    const stack: { indent: number; id: string }[] = [];
    for (const line of parseMirror(content).tasks) {
      while (stack.length && (stack[stack.length - 1]?.indent ?? 0) >= line.indent) stack.pop();
      if (!line.id) continue;
      if (await deps.taskExists(line.id)) {
        stack.push({ indent: line.indent, id: line.id });
        continue;
      }
      if (!line.title) continue;
      const parentId = stack[stack.length - 1]?.id;
      try {
        const task = await deps.run<TaskView>("ws.task.add", {
          title: line.title,
          projectId,
          ...(parentId ? { parentId } : {}),
          status: line.status === "doing" ? "doing" : "todo",
          priority: line.priority,
          ...(line.dueDate ? { dueDate: line.dueDate } : {}),
          ...(line.dueDate && line.dueTime ? { dueTime: line.dueTime } : {}),
          // Закрита повторювана задача з повтором породила б наступника — повтор лише відкритим.
          ...(line.repeat && line.status !== "done" ? { repeat: line.repeat } : {}),
        });
        if (line.status === "done") await deps.run("ws.task.complete", { id: task.id });
        else if (line.status === "cancelled") {
          await deps.run("ws.task.update", { id: task.id, status: "cancelled" });
        }
        report.tasksRestored++;
        stack.push({ indent: line.indent, id: task.id });
      } catch (e) {
        report.warnings.push(`${rel}: ${line.title}: ${e instanceof Error ? e.message : e}`);
      }
    }
    const imported = await deps.run<MirrorImportResult>("ws.mirror.import", { path: rel });
    report.tasksCreated += imported.created.length;
    if (imported.status === "skipped") report.warnings.push(`${rel}: ${imported.reason}`);
  }
  return report;
}
