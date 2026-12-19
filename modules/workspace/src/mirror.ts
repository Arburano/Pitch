/**
 * Дзеркало задач у `Задачі.md` (PROACTIVE, рішення 28–30): експорт, імпорт правок із
 * Obsidian (злиття поле за полем), перебудова, стан. БД — джерело правди; файл можна видалити.
 */
import { type AnyCommand, defineCommand } from "@study/commands";
import { getMeta, schema, setMeta } from "@study/db";
import { eq, isNull, like } from "drizzle-orm";
import { z } from "zod";
import { type Project, repos, type Task, timeZoneOf, type WorkspaceCtx } from "./context";
import { WorkspaceError } from "./errors";
import {
  type FieldConflict,
  generateMirror,
  INBOX_FOLDER,
  INBOX_KEY,
  lineFields,
  MIRROR_SCHEMA_VERSION,
  type MirrorFields,
  mergeFields,
  mirrorPath,
  type ParsedMirror,
  type PreservedContent,
  parseMirror,
  projectTask,
} from "./mirrorFormat";
import { createTask, taskComplete, taskReopen, taskUpdate } from "./task";
import { uuidv5 } from "./uuid";

const { wsTask, localMeta } = schema;

/** Підмножина `VaultFs` (`@study/vault`), якою користується дзеркало. Шляхи абсолютні, `/`. */
export interface MirrorFs {
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string, options?: { recursive?: boolean }): Promise<void>;
  mkdir(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
}

export interface MirrorCtx extends WorkspaceCtx {
  /** Сховище нотаток — ті самі `fs` і `root`, що в `NotesCtx`. */
  notes: {
    fs: MirrorFs;
    root: string;
    /**
     * Створити теку проєкту без `notes_folder` (застосунок передає `notes.folder.ensure`) і
     * повернути її шлях. Немає — такі проєкти пропускаються (`skipped: "no_folder"`).
     */
    ensureFolder?: ((path: string) => Promise<string>) | undefined;
  };
}

// ---------- стан (local_meta, не синхронізується) ----------

/**
 * Стан дзеркала одного файлу — замість таблиці `ws_mirror` (рішення 30): рядок `local_meta`
 * `ws.mirror:<projectId|inbox>`. Локальний для пристрою, не йде в синк, перебудовується.
 */
export interface MirrorState {
  v: 1;
  path: string;
  /** SHA-256 файлу після останнього запису / імпорту. */
  fileHash: string;
  exportedAt: string;
  /** Останній експортований рядок і rev задачі на той момент. */
  tasks: Record<string, { line: string; rev: string }>;
}

export const MIRROR_META_PREFIX = "ws.mirror:";
const metaKey = (projectKey: string) => `${MIRROR_META_PREFIX}${projectKey}`;

export async function readMirrorState(
  ctx: WorkspaceCtx,
  projectKey: string,
): Promise<MirrorState | null> {
  const raw = await getMeta(ctx.store.db, metaKey(projectKey));
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as MirrorState;
    return v && v.v === 1 && typeof v.tasks === "object" ? v : null;
  } catch {
    return null;
  }
}

async function writeMirrorState(ctx: WorkspaceCtx, projectKey: string, s: MirrorState) {
  await setMeta(ctx.store.db, metaKey(projectKey), JSON.stringify(s));
}

// ---------- ФС ----------

const abs = (ctx: MirrorCtx, rel: string) => `${ctx.notes.root.replace(/\/+$/, "")}/${rel}`;
const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function readIfExists(ctx: MirrorCtx, rel: string): Promise<string | null> {
  const path = abs(ctx, rel);
  if (!(await ctx.notes.fs.exists(path))) return null;
  return ctx.notes.fs.readText(path);
}

/** Атомарний запис як у `modules/notes`: прихований tmp у тій самій теці → rename. */
async function writeAtomic(ctx: MirrorCtx, rel: string, content: string): Promise<void> {
  const { fs } = ctx.notes;
  const dir = parentOf(rel);
  const name = rel.slice(dir ? dir.length + 1 : 0);
  await fs.mkdir(abs(ctx, dir));
  const tmp = abs(
    ctx,
    `${dir ? `${dir}/` : ""}.${name}.${Math.random().toString(36).slice(2, 10)}.tmp`,
  );
  const target = abs(ctx, rel);
  await fs.writeText(tmp, content);
  try {
    await fs.rename(tmp, target);
    return;
  } catch (e) {
    if (!(await fs.exists(target).catch(() => false))) {
      await fs.remove(tmp).catch(() => undefined);
      throw e;
    }
  }
  // ФС не перезаписує при rename (деякі адаптери Android).
  await fs.remove(target);
  try {
    await fs.rename(tmp, target);
  } catch {
    await fs.writeText(target, content);
    await fs.remove(tmp).catch(() => undefined);
  }
}

// ---------- цілі ----------

interface Target {
  projectKey: string;
  project: Project | null;
  name: string;
}

async function targets(ctx: WorkspaceCtx, projectId?: string): Promise<Target[]> {
  const inbox: Target = { projectKey: INBOX_KEY, project: null, name: INBOX_FOLDER };
  if (projectId === INBOX_KEY) return [inbox];
  if (projectId) {
    const p = await repos(ctx).projects.get(projectId);
    if (!p) throw new WorkspaceError("not_found", `Project ${projectId} not found`);
    return [{ projectKey: p.id, project: p, name: p.name }];
  }
  const projects = (await repos(ctx).projects.list()).sort(
    (a, b) => a.sortKey.localeCompare(b.sortKey) || a.id.localeCompare(b.id),
  );
  return [inbox, ...projects.map((p) => ({ projectKey: p.id, project: p, name: p.name }))];
}

/** Шлях файлу цілі; null — у проєкту немає теки, а створити її нічим. */
async function resolvePath(ctx: MirrorCtx, t: Target, create: boolean): Promise<string | null> {
  if (!t.project) return mirrorPath(INBOX_FOLDER);
  if (t.project.notesFolder) return mirrorPath(t.project.notesFolder);
  if (!create || !ctx.notes.ensureFolder) return null;
  const folder = await ctx.notes.ensureFolder(t.project.name);
  await repos(ctx).projects.update(t.project.id, { notesFolder: folder });
  return mirrorPath(folder);
}

async function tasksOf(ctx: WorkspaceCtx, t: Target): Promise<Task[]> {
  return repos(ctx).tasks.list(
    t.project ? eq(wsTask.projectId, t.project.id) : isNull(wsTask.projectId),
  );
}

// ---------- експорт ----------

export interface MirrorExportResult {
  projectId: string;
  path: string | null;
  /** `written` — файл змінено; `unchanged` — байти ті самі; `skipped` — див. `reason`. */
  status: "written" | "unchanged" | "skipped";
  reason?: "no_folder";
  tasks: number;
  /** Перед записом знайдено непрочитані правки у файлі — спершу виконано імпорт. */
  imported?: MirrorImportResult;
}

async function exportTarget(
  ctx: MirrorCtx,
  t: Target,
  opts: {
    importFirst: boolean;
    fileModifiedAt?: number | undefined;
    /** Перенесений вміст замість розібраного з файлу (імпорт прибирає поглинуті рядки). */
    preserved?: PreservedContent | undefined;
  },
): Promise<MirrorExportResult> {
  const path = await resolvePath(ctx, t, true);
  if (!path) {
    return {
      projectId: t.projectKey,
      path: null,
      status: "skipped",
      reason: "no_folder",
      tasks: 0,
    };
  }
  let content = await readIfExists(ctx, path);
  let imported: MirrorImportResult | undefined;
  if (opts.importFirst && content !== null) {
    const state = await readMirrorState(ctx, t.projectKey);
    // Файл змінено після нашого запису (Obsidian, Syncthing) — не перезаписуємо правки.
    if (!state || state.fileHash !== (await sha256Hex(content))) {
      imported = await importContent(ctx, path, content, opts.fileModifiedAt);
      content = await readIfExists(ctx, path);
    }
  }
  const parsed = content === null ? null : parseMirror(content);
  const tasks = await tasksOf(ctx, t);
  const gen = generateMirror({
    projectKey: t.projectKey,
    name: t.name,
    tasks,
    nowMs: ctx.now().getTime(),
    timeZone: timeZoneOf(ctx),
    preserved: opts.preserved ?? (parsed?.isMirror ? parsed.preserved : undefined),
  });
  const changed = gen.content !== content;
  if (changed) await writeAtomic(ctx, path, gen.content);
  const revs = new Map(tasks.map((x) => [x.id, x.rev]));
  await writeMirrorState(ctx, t.projectKey, {
    v: 1,
    path,
    fileHash: await sha256Hex(gen.content),
    exportedAt: ctx.now().toISOString(),
    tasks: Object.fromEntries(
      gen.lines.map((l) => [l.id, { line: l.line.trimStart(), rev: revs.get(l.id) ?? "" }]),
    ),
  });
  return {
    projectId: t.projectKey,
    path,
    status: changed ? "written" : "unchanged",
    tasks: gen.lines.length,
    ...(imported ? { imported } : {}),
  };
}

// ---------- імпорт ----------

export interface MirrorTaskChange {
  taskId: string;
  title: string;
  fields: (keyof MirrorFields)[];
}

export interface MirrorConflict extends FieldConflict {
  taskId: string;
  title: string;
}

export interface MirrorImportResult {
  path: string;
  projectId: string | null;
  status: "imported" | "skipped";
  reason?: "not_mirror" | "unknown_project" | "other_path" | "newer_schema";
  updated: MirrorTaskChange[];
  created: string[];
  conflicts: MirrorConflict[];
  warnings: string[];
  /** Файл переписано (нові id, нормалізація). */
  rewritten: boolean;
}

const skippedImport = (
  path: string,
  projectId: string | null,
  reason: NonNullable<MirrorImportResult["reason"]>,
): MirrorImportResult => ({
  path,
  projectId,
  status: "skipped",
  reason,
  updated: [],
  created: [],
  conflicts: [],
  warnings: [],
  rewritten: false,
});

async function targetOf(ctx: WorkspaceCtx, parsed: ParsedMirror): Promise<Target | null> {
  if (parsed.projectKey === INBOX_KEY) {
    return { projectKey: INBOX_KEY, project: null, name: INBOX_FOLDER };
  }
  if (!parsed.projectKey) return null;
  const p = await repos(ctx).projects.get(parsed.projectKey);
  return p ? { projectKey: p.id, project: p, name: p.name } : null;
}

const asUser = (ctx: MirrorCtx): MirrorCtx => ({ ...ctx, caller: "user" });

/** Застосувати поля з файлу до задачі командами (як дія користувача). */
async function applyPatch(ctx: MirrorCtx, task: Task, patch: Partial<MirrorFields>) {
  const c = asUser(ctx);
  const target = patch.status;
  const wasClosed = task.status === "done" || task.status === "cancelled";
  if (target && wasClosed && target !== task.status) {
    await taskReopen.run({ id: task.id }, c);
  }
  const update: Record<string, unknown> = { id: task.id };
  if (patch.title !== undefined) update.title = patch.title;
  if (patch.priority !== undefined) update.priority = patch.priority;
  if (patch.repeat !== undefined) update.repeat = patch.repeat;
  if (patch.dueDate !== undefined || patch.dueTime !== undefined) {
    const date = patch.dueDate !== undefined ? patch.dueDate : task.dueLocalDate;
    const time = patch.dueTime !== undefined ? patch.dueTime : task.dueLocalTime;
    update.dueDate = date;
    update.dueTime = date ? time : null;
  }
  if (target === "doing" || target === "cancelled") update.status = target;
  else if (target === "todo" && task.status === "doing") update.status = "todo";
  // `plan_date` з'явиться у W8d; до того ⏳ лише читається (див. warnings).
  if (Object.keys(update).length > 1) {
    await taskUpdate.run(taskUpdate.input.parse(update), c);
  }
  if (target === "done" && task.status !== "done") {
    await taskComplete.run({ id: task.id, withSubtasks: false }, c);
  }
}

async function importContent(
  ctx: MirrorCtx,
  path: string,
  content: string,
  fileModifiedAt: number | undefined,
): Promise<MirrorImportResult> {
  const parsed = parseMirror(content);
  if (!parsed.isMirror) return skippedImport(path, null, "not_mirror");
  if ((parsed.schemaVersion ?? 0) > MIRROR_SCHEMA_VERSION) {
    return skippedImport(path, parsed.projectKey, "newer_schema");
  }
  const t = await targetOf(ctx, parsed);
  if (!t) return skippedImport(path, parsed.projectKey, "unknown_project");
  const expected = await resolvePath(ctx, t, false);
  if (!expected || expected.toLowerCase() !== path.toLowerCase()) {
    return skippedImport(path, t.projectKey, "other_path");
  }
  const state = await readMirrorState(ctx, t.projectKey);
  const fileTime = fileModifiedAt ?? ctx.now().getTime();
  const result: MirrorImportResult = {
    path,
    projectId: t.projectKey,
    status: "imported",
    updated: [],
    created: [],
    conflicts: [],
    warnings: [],
    rewritten: false,
  };
  const seen = new Set<string>();
  for (const line of parsed.tasks) {
    if (!line.id) continue;
    if (seen.has(line.id)) {
      result.warnings.push(`duplicate line for ${line.id}: only the first one is used`);
      continue;
    }
    seen.add(line.id);
    const task = await repos(ctx).tasks.get(line.id);
    if (!task) {
      result.warnings.push(`task ${line.id} not found or deleted: line dropped`);
      continue;
    }
    const prev = state?.tasks[line.id];
    const raw = line.raw.trim();
    if (prev && prev.line.trim() === raw) continue;
    if (line.planDate !== (task as { planDate?: string | null }).planDate && line.planDate) {
      result.warnings.push(`${line.id}: ⏳ plan date is not stored yet`);
    }
    const merge = mergeFields({
      base: prev ? lineFields(prev.line) : null,
      file: line,
      app: projectTask(task),
      appChanged: !prev || prev.rev !== task.rev,
      fileNewer: fileTime > task.updatedAt,
    });
    delete merge.patch.planDate;
    result.warnings.push(...merge.warnings.map((w) => `${line.id}: ${w}`));
    for (const c of merge.conflicts) {
      if (c.field === "planDate") continue;
      result.conflicts.push({ ...c, taskId: task.id, title: task.title });
    }
    const fields = Object.keys(merge.patch) as (keyof MirrorFields)[];
    if (!fields.length) continue;
    try {
      await applyPatch(ctx, task, merge.patch);
      result.updated.push({ taskId: task.id, title: task.title, fields });
    } catch (e) {
      result.warnings.push(`${line.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Нові рядки без id під «Відкриті» → нові задачі (id детермінований від вмісту файлу:
  // повторний імпорт того самого файлу після збою не створить дублів).
  const fileHash = await sha256Hex(content);
  const consumed: string[] = [];
  const parentAt: { indent: number; id: string }[] = [];
  let n = 0;
  for (const line of parsed.tasks) {
    if (line.section !== "open") continue;
    while (parentAt.length && (parentAt[parentAt.length - 1]?.indent ?? 0) >= line.indent) {
      parentAt.pop();
    }
    const parentId = parentAt[parentAt.length - 1]?.id ?? null;
    if (line.id) {
      parentAt.push({ indent: line.indent, id: line.id });
      continue;
    }
    if (!line.title) {
      result.warnings.push(`line ${line.lineNo + 1}: new task without a title ignored`);
      continue;
    }
    const id = await uuidv5(`ws:mirror:new:${t.projectKey}:${fileHash}:${n++}`);
    try {
      const parent = parentId ? await repos(ctx).tasks.get(parentId) : undefined;
      if (line.repeat === undefined) {
        result.warnings.push(`line ${line.lineNo + 1}: unsupported repeat "${line.repeatText}"`);
      }
      const created = await createTask(
        asUser(ctx),
        {
          title: line.title,
          projectId: t.project?.id ?? null,
          parentId: parent && parent.projectId === (t.project?.id ?? null) ? parent.id : null,
          status: line.status === "doing" ? "doing" : "todo",
          priority: line.priority,
          dueDate: line.dueDate,
          dueTime: line.dueTime,
          repeat: line.repeat ?? null,
          source: "user",
        },
        id,
      );
      if (line.status === "done" && created.status !== "done") {
        await taskComplete.run({ id: created.id, withSubtasks: false }, asUser(ctx));
      } else if (line.status === "cancelled" && created.status !== "cancelled") {
        await taskUpdate.run({ id: created.id, status: "cancelled" }, asUser(ctx));
      }
      result.created.push(created.id);
      consumed.push(line.raw);
      parentAt.push({ indent: line.indent, id: created.id });
    } catch (e) {
      result.warnings.push(
        `line ${line.lineNo + 1}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  // Імпортовані рядки без id прибираємо з перенесеного вмісту — їх замінять рядки з id.
  const left = [...consumed];
  const preserved = {
    ...parsed.preserved,
    openExtra: parsed.preserved.openExtra.filter((l) => {
      const i = left.indexOf(l);
      if (i < 0) return true;
      left.splice(i, 1);
      return false;
    }),
  };
  const written = await exportTarget(ctx, t, { importFirst: false, preserved });
  result.rewritten = written.status === "written";
  return result;
}

// ---------- команди ----------

const PROJECT_DESC = 'project id or "inbox"; omitted = inbox and every project';

export const mirrorExport = defineCommand({
  id: "ws.mirror.export",
  summary:
    "Write tasks to the Задачі.md mirror files (Obsidian Tasks syntax); unread edits in a file are imported first",
  input: z.object({
    projectId: z.string().optional().describe(PROJECT_DESC),
    modifiedAt: z
      .string()
      .datetime()
      .optional()
      .describe("file modification time (UTC ISO) for the import-first merge; default now"),
  }),
  mutates: true,
  run: async (input, ctx: MirrorCtx): Promise<{ results: MirrorExportResult[] }> => {
    const fileModifiedAt = input.modifiedAt ? Date.parse(input.modifiedAt) : undefined;
    const results: MirrorExportResult[] = [];
    for (const t of await targets(ctx, input.projectId)) {
      results.push(await exportTarget(ctx, t, { importFirst: true, fileModifiedAt }));
    }
    return { results };
  },
});

export const mirrorImport = defineCommand({
  id: "ws.mirror.import",
  summary:
    "Apply edits made in a Задачі.md mirror file (field-level merge, newer side wins); new lines become tasks",
  input: z.object({
    path: z.string().min(1).describe("file path relative to the notes vault"),
    modifiedAt: z
      .string()
      .datetime()
      .optional()
      .describe("file modification time (UTC ISO); default now"),
  }),
  mutates: true,
  run: async (input, ctx: MirrorCtx): Promise<MirrorImportResult> => {
    const path = input.path.replace(/\\/g, "/").replace(/^\/+/, "");
    if (path.split("/").some((s) => s === ".." || s === ".")) {
      throw new WorkspaceError("invalid", `Bad path "${input.path}"`);
    }
    const content = await readIfExists(ctx, path);
    if (content === null) throw new WorkspaceError("not_found", `File ${path} not found`);
    return importContent(
      ctx,
      path,
      content,
      input.modifiedAt ? Date.parse(input.modifiedAt) : undefined,
    );
  },
});

export const mirrorRebuild = defineCommand({
  id: "ws.mirror.rebuild",
  summary:
    "Forget mirror state and rewrite every Задачі.md from the database (task lines in files are replaced; user text is kept)",
  input: z.object({}),
  mutates: true,
  run: async (_input, ctx: MirrorCtx): Promise<{ results: MirrorExportResult[] }> => {
    await ctx.store.db.delete(localMeta).where(like(localMeta.key, `${MIRROR_META_PREFIX}%`));
    const results: MirrorExportResult[] = [];
    for (const t of await targets(ctx)) {
      results.push(await exportTarget(ctx, t, { importFirst: false }));
    }
    return { results };
  },
});

export interface MirrorStatusItem {
  projectId: string;
  path: string | null;
  exists: boolean;
  exportedAt: string | null;
  /** Файл змінено після нашого запису (треба імпорт). */
  fileChanged: boolean;
  /** Задачі змінились після експорту (треба експорт). */
  pendingTasks: number;
}

export const mirrorStatus = defineCommand({
  id: "ws.mirror.status",
  summary: "Show the state of every Задачі.md mirror: path, last export, pending changes",
  input: z.object({ projectId: z.string().optional().describe(PROJECT_DESC) }),
  mutates: false,
  run: async (input, ctx: MirrorCtx): Promise<{ items: MirrorStatusItem[] }> => {
    const items: MirrorStatusItem[] = [];
    for (const t of await targets(ctx, input.projectId)) {
      const path = await resolvePath(ctx, t, false);
      const state = await readMirrorState(ctx, t.projectKey);
      const content = path ? await readIfExists(ctx, path) : null;
      const tasks = await tasksOf(ctx, t);
      const known = state?.tasks ?? {};
      const exported = new Set(Object.keys(known));
      const gen = generateMirror({
        projectKey: t.projectKey,
        name: t.name,
        tasks,
        nowMs: ctx.now().getTime(),
        timeZone: timeZoneOf(ctx),
      });
      const should = new Set(gen.lines.map((l) => l.id));
      let pending = 0;
      for (const task of tasks) {
        if (should.has(task.id) !== exported.has(task.id)) pending++;
        else if (exported.has(task.id) && known[task.id]?.rev !== task.rev) pending++;
      }
      items.push({
        projectId: t.projectKey,
        path,
        exists: content !== null,
        exportedAt: state?.exportedAt ?? null,
        fileChanged: content !== null && (!state || state.fileHash !== (await sha256Hex(content))),
        pendingTasks: pending,
      });
    }
    return { items };
  },
});

/**
 * Команди дзеркала: інший контекст (`MirrorCtx` — потрібне сховище нотаток), тож окремо від
 * `workspaceCommands`. Агенту не віддаються (PROACTIVE, «Команди»: агент — ні).
 */
export const workspaceMirrorCommands: AnyCommand<MirrorCtx>[] = [
  mirrorExport,
  mirrorImport,
  mirrorRebuild,
  mirrorStatus,
];

/**
 * Ключ дзеркала задачі (`projectId` або `inbox`) — щоб застосунок після мутації знав, який
 * файл експортувати. Для переміщення між проєктами експортуйте обидва (або все).
 */
export async function mirrorKeyOfTask(ctx: WorkspaceCtx, taskId: string): Promise<string | null> {
  const row = await ctx.store.db
    .select({ projectId: wsTask.projectId })
    .from(wsTask)
    .where(eq(wsTask.id, taskId))
    .get();
  if (!row) return null;
  return row.projectId ?? INBOX_KEY;
}
