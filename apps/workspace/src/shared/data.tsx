import { AgentError, type ProposalView } from "@study/agent-module";
import { CommandError, Registry } from "@study/commands";
import { getMeta, openStore, setMeta } from "@study/db";
import { type NotesCtx, NotesError, notesCommands } from "@study/notes-module";
import {
  deviceTimeZone,
  type Project,
  type TaskView,
  type WorkspaceCtx,
  WorkspaceError,
  workspaceCommands,
  zonedToUtc,
} from "@study/workspace-module";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useI18n } from "../i18n";
import {
  getPlatform,
  type NotesFolderHost,
  type NotifyHost,
  type WorkspacePlatform,
} from "../platform";
import {
  APPLY_EDITED,
  createAgentHost,
  geminiKeyStore,
  groqKeyStore,
  type HostLlm,
  type HostModels,
  setAgentLanguage,
} from "./agentHost";
import { DEMO_PROJECTS, DEMO_TASKS, DEMO_TIME, demoDate } from "./demo";
import { createDemoLlm } from "./demoAgent";
import { noteTitleOf } from "./demoNotes";
import { todayLocal } from "./format";
import { relinkPlan } from "./relink";

type Invoke = <T>(id: string, input?: unknown) => Promise<T>;

export interface Workspace {
  /** Виклик команди `ws.*` або `notes.*` як користувач (без пропозицій). */
  invoke: Invoke;
  /** Зростає після кожної зміни — запити перечитуються. */
  version: number;
  /** Виконати мутацію й перечитати екрани. */
  mutate: Invoke;
  /**
   * Мутація `ws.*` з «зараз» = `at` (epoch мс, не пізніше за справжнє зараз): дії зі шторки
   * (пауза, стоп, «Виконано») записуються часом натиску, а не часом застосування.
   */
  mutateAt: <T>(at: number, id: string, input?: unknown) => Promise<T>;
  /** Перечитати екрани без мутації (агент записав відповідь-помилку й кинув виняток). */
  refresh(): void;
  mock: boolean;
  /** Відкрито в іншій вкладці — лише перегляд. */
  readOnly: boolean;
  /** Модель агента (Gemini з ключем або демо). */
  agentLlm: HostLlm;
  /** Моделі агента (W8a): ключі «є / немає», демо, лімітер. */
  agentModels: HostModels;
  /** Тека нотаток на диску (Tauri); `null` — браузерне демо. */
  notesFolder: NotesFolder | null;
  /** Браузерні сповіщення (`Notification`); у Tauri вимкнено — там шторка (`notify`). */
  browserNotifications: boolean;
  /** Шторка сповіщень (W7): Android — плагін, браузер — фейк, ПК — `null`. */
  notify: NotifyHost | null;
  /** Виклик як `invoke`, але з «зараз» = `at` (див. `mutateAt`). */
  invokeAt: <T>(at: number, id: string, input?: unknown) => Promise<T>;
}

/** Тека нотаток і перевідкриття сховища після її зміни. */
export interface NotesFolder {
  host: NotesFolderHost;
  /** Змінити теку (`null` — типова) і перевідкрити нотатки; повертає шлях, що діє. */
  change(path: string | null): Promise<string>;
}

/** Зміна в режимі «лише читання» (база відкрита в іншій вкладці). */
export class ReadOnlyError extends Error {
  constructor() {
    super("The database is open in another tab: read-only here");
    this.name = "ReadOnlyError";
  }
}

/** Маркер у `local_meta`: демо-дані вже засіяні (пишеться в тій самій транзакції). */
export const DEMO_SEEDED = "workspace_demo_seeded";
/** Маркер записів часу (T2): демо-бази, засіяні до таймера, отримують їх один раз. */
export const DEMO_TIME_SEEDED = "workspace_demo_time_seeded";

type Ready = Omit<Workspace, "version" | "mutate" | "mutateAt" | "refresh">;
type Boot =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; ws: Ready };

const WorkspaceContext = createContext<Workspace | null>(null);

/** Текст помилки для людини: повідомлення команди без стеку. */
export function errorMessage(e: unknown): string {
  if (
    e instanceof WorkspaceError ||
    e instanceof CommandError ||
    e instanceof NotesError ||
    e instanceof AgentError
  )
    return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

/**
 * Демо-проєкти й задачі. Виконані в минулі дні задачі закриваються з підміненим «зараз»
 * (`setNow`), щоб Огляд і серія мали історію.
 */
async function seedDemo(invoke: Invoke, setNow: (ms: number | null) => void) {
  const today = todayLocal();
  const tz = deviceTimeZone();
  const ids = new Map<string, string>();
  const taskIds = new Map<string, string>();
  for (const [i, p] of DEMO_PROJECTS.entries()) {
    const row = await invoke<Project>("ws.project.add", {
      name: p.name,
      goal: p.goal,
      status: p.status,
      ...(p.notesFolder ? { notesFolder: p.notesFolder } : {}),
      ...(p.icon ? { icon: p.icon } : {}),
      ...(p.due !== undefined ? { dueDate: demoDate(today, p.due) } : {}),
      sortKey: String(i).padStart(3, "0"),
    });
    ids.set(p.key, row.id);
  }
  for (const d of DEMO_TASKS) {
    const task = await invoke<TaskView>("ws.task.add", {
      title: d.title,
      projectId: d.project ? ids.get(d.project) : null,
      priority: d.priority,
      ...(d.due !== null ? { dueDate: demoDate(today, d.due) } : {}),
      ...(d.time ? { dueTime: d.time } : {}),
      ...(d.reminders ? { reminders: d.reminders } : {}),
      ...(d.repeat ? { repeat: d.repeat } : {}),
      ...(d.checklist ? { checklist: d.checklist } : {}),
      ...(d.note ? { note: d.note } : {}),
      ...(d.notes
        ? { links: d.notes.map((ref) => ({ kind: "note", ref, title: noteTitleOf(ref) })) }
        : {}),
      ...(d.status ? { status: d.status } : {}),
    });
    if (!taskIds.has(d.title)) taskIds.set(d.title, task.id);
    if (d.done === undefined) continue;
    setNow(d.done === 0 ? null : zonedToUtc(demoDate(today, d.done), d.time ?? "18:00", tz));
    try {
      await invoke("ws.task.complete", { id: task.id });
    } finally {
      setNow(null);
    }
  }
  await seedTime(invoke, ids, taskIds);
}

/** Демо-записи часу за два тижні через `ws.timer.add`; ще не закінчені сьогоднішні — пропускаються. */
async function seedTime(invoke: Invoke, projects: Map<string, string>, tasks: Map<string, string>) {
  const today = todayLocal();
  const tz = deviceTimeZone();
  const now = Date.now();
  for (const e of DEMO_TIME) {
    const start = zonedToUtc(demoDate(today, e.day), e.at, tz);
    if (start + e.minutes * 60_000 > now) continue;
    const projectId = e.project ? projects.get(e.project) : undefined;
    if (e.project && !projectId) continue;
    const taskId = e.task ? tasks.get(e.task) : undefined;
    await invoke("ws.timer.add", {
      startedAt: new Date(start).toISOString(),
      minutes: e.minutes,
      ...(projectId ? { projectId } : {}),
      ...(taskId ? { taskId } : {}),
      ...(e.planned ? { kind: "pomodoro", plannedMinutes: e.planned } : {}),
      ...(e.note ? { note: e.note } : {}),
    });
  }
}

/** Демо-база з часів до таймера: проєкти й задачі шукаються за назвами. */
async function seedTimeLater(invoke: Invoke) {
  const existing = await invoke<{ total: number }>("ws.timer.list", { limit: 1 });
  if (existing.total > 0) return;
  const rows = await invoke<Project[]>("ws.project.list", { all: true });
  const byName = new Map(rows.map((p) => [p.name, p.id]));
  const projects = new Map<string, string>();
  for (const p of DEMO_PROJECTS) {
    const id = byName.get(p.name);
    if (id) projects.set(p.key, id);
  }
  if (projects.size === 0) return;
  const tasks = new Map<string, string>();
  for (const x of await invoke<TaskView[]>("ws.task.list", {})) {
    if (!tasks.has(x.title)) tasks.set(x.title, x.id);
  }
  await seedTime(invoke, projects, tasks);
}

/**
 * Команди нотаток (`notes.*`) — окремий реєстр над сховищем `.md`. Сховище відкривається
 * паралельно з базою; помилка сховища не ламає задачі — лише виклики `notes.*` (повторна
 * спроба відкриває його знову).
 */
function notesInvoker(platform: WorkspacePlatform): {
  invoke: Invoke;
  ctx(): Promise<NotesCtx>;
  /** Забути відкрите сховище (змінилась тека) — наступний виклик відкриє його заново. */
  reset(): void;
} {
  const registry = new Registry(notesCommands);
  let opening: Promise<NotesCtx> | null = null;
  const open = () => {
    opening ??= platform.openNotes().then(
      (n): NotesCtx => ({ fs: n.fs, root: n.root, now: () => new Date() }),
      (e: unknown) => {
        opening = null;
        throw e;
      },
    );
    return opening;
  };
  // Почати відкривати одразу, щоб вкладка «Нотатки» не чекала; помилку покаже перший виклик.
  open().catch((e: unknown) => console.error("workspace: could not open the notes vault", e));
  const invoke = async <T,>(id: string, input: unknown = {}): Promise<T> => {
    const ctx = await open();
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error(`${id} was not applied`);
    return r.output as T;
  };
  return {
    invoke,
    ctx: open,
    reset: () => {
      opening = null;
    },
  };
}

async function boot(): Promise<Ready> {
  const platform = await getPlatform();
  const notesHost = notesInvoker(platform);
  const notes = notesHost.invoke;
  const sql = await platform.openSql();
  const store = await openStore(sql.executor, { deviceKind: platform.deviceKind });
  let fixedNow: number | null = null;
  const now = () => new Date(fixedNow ?? Date.now());
  const ctx: WorkspaceCtx = { store, now };
  const registry = new Registry(workspaceCommands);
  const relink = async (id: string, input: unknown, out: unknown) => {
    // Шляхи нотаток змінилися — зв'язки задач (`links_json`) ідуть за ними.
    const plan = relinkPlan(id, input, out);
    if (plan) {
      const r = await registry.invoke("ws.task.relink", plan, ctx, { caller: "user" });
      if (r.status !== "done") throw new Error("ws.task.relink was not applied");
    }
  };
  // Агент: розмови й пропозиції — у тій самій базі; інструменти — ws.* і notes.* (W5).
  const agent = createAgentHost({
    store,
    now,
    notesCtx: notesHost.ctx,
    // Демо-модель відповідає лише без ключа (і в браузері, і на пристрої) — HostLlm.
    demo: createDemoLlm(),
    fetch: platform.fetch,
  });
  // Ключ із системного сховища; недоступне сховище не зупиняє запуск (ключ — лише до закриття).
  await geminiKeyStore
    .attach(platform.secrets)
    .catch((e: unknown) =>
      console.warn("workspace: could not read the Gemini key", errorMessage(e)),
    );
  await groqKeyStore
    .attach(platform.secrets)
    .catch((e: unknown) => console.warn("workspace: could not read the Groq key", errorMessage(e)));
  const invoke = async <T,>(id: string, input: unknown = {}): Promise<T> => {
    if (id === APPLY_EDITED) {
      const i = input as { id: string; input: unknown };
      const out = await agent.applyEdited(i.id, i.input, (command, edited) =>
        invoke(command, edited),
      );
      return out as T;
    }
    if (id.startsWith("agent.")) {
      const out = await agent.run<T>(id, input);
      if (id === "agent.proposal.apply") {
        const { proposal, result } = out as { proposal: ProposalView; result: unknown };
        if (proposal.command.startsWith("notes."))
          await relink(proposal.command, proposal.input, result);
      }
      return out;
    }
    if (id.startsWith("notes.")) {
      const out = await notes<T>(id, input);
      await relink(id, input, out);
      return out;
    }
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error(`${id} was not applied`);
    return r.output as T;
  };
  const invokeAt = async <T,>(at: number, id: string, input: unknown = {}): Promise<T> => {
    // Як у сіді: «зараз» підміняється лише на час виклику (команди читають ctx.now()).
    fixedNow = Math.min(at, Date.now());
    try {
      return await invoke<T>(id, input);
    } finally {
      fixedNow = null;
    }
  };
  if (!sql.readOnly && platform.mock) {
    // Демо — одна транзакція з маркером: reload посеред сіду не лишає півбази.
    await sql.transaction(async () => {
      if (await getMeta(store.db, DEMO_SEEDED)) {
        if (!(await getMeta(store.db, DEMO_TIME_SEEDED))) {
          await seedTimeLater(invoke);
          await setMeta(store.db, DEMO_TIME_SEEDED, new Date().toISOString());
        }
        return;
      }
      // Бази без маркера, де вже є проєкти, не засіваємо вдруге.
      const existing = await invoke<Project[]>("ws.project.list", { all: true });
      if (existing.length === 0) {
        await seedDemo(invoke, (ms) => {
          fixedNow = ms;
        });
      }
      await setMeta(store.db, DEMO_SEEDED, new Date().toISOString());
      await setMeta(store.db, DEMO_TIME_SEEDED, new Date().toISOString());
    });
  }
  const folder = platform.notesFolder;
  const notesFolder: NotesFolder | null = folder
    ? {
        host: folder,
        async change(path) {
          const out = await folder.set(path);
          notesHost.reset();
          return out;
        },
      }
    : null;
  return {
    invoke,
    mock: platform.mock,
    readOnly: sql.readOnly,
    agentLlm: agent.llm,
    agentModels: agent.models,
    notesFolder,
    browserNotifications: platform.browserNotifications,
    notify: platform.notify,
    invokeAt,
  };
}

let booting: Promise<Ready> | null = null;

export function WorkspaceProvider({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: (state: { status: "loading" } | { status: "error"; message: string }) => ReactNode;
}) {
  const { locale } = useI18n();
  const [state, setState] = useState<Boot>({ status: "loading" });
  const [version, setVersion] = useState(0);
  useEffect(() => setAgentLanguage(locale), [locale]);
  useEffect(() => {
    let alive = true;
    booting ??= boot();
    booting.then(
      (ws) => alive && setState({ status: "ready", ws }),
      (e: unknown) => {
        console.error("workspace: could not open the database", e);
        booting = null;
        if (alive) setState({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const ready = state.status === "ready" ? state.ws : null;
  const mutate = useCallback(
    async <T,>(id: string, input?: unknown) => {
      if (!ready) throw new Error("Database is not open yet");
      if (ready.readOnly) throw new ReadOnlyError();
      const out = await ready.invoke<T>(id, input);
      setVersion((v) => v + 1);
      return out;
    },
    [ready],
  );
  const mutateAt = useCallback(
    async <T,>(at: number, id: string, input?: unknown) => {
      if (!ready) throw new Error("Database is not open yet");
      if (ready.readOnly) throw new ReadOnlyError();
      const out = await ready.invokeAt<T>(at, id, input);
      setVersion((v) => v + 1);
      return out;
    },
    [ready],
  );
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const value = useMemo(
    () => (ready ? { ...ready, version, mutate, mutateAt, refresh } : null),
    [ready, version, mutate, mutateAt, refresh],
  );
  if (state.status !== "ready" || !value) return <>{fallback(state as never)}</>;
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): Workspace {
  const v = useContext(WorkspaceContext);
  if (!v) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return v;
}

export type Query<T> =
  | { status: "loading"; data?: undefined; retry(): void }
  | { status: "error"; message: string; data?: undefined; retry(): void }
  | { status: "ready"; data: T; retry(): void };

/**
 * Читання через команду; перечитується, коли змінились `input` або відбулася мутація.
 * `once` — прочитати один раз (форма: після видалення запис уже не існує).
 * `keepPrevious` — поки читається новий input, показувати попередні дані (живий розбір фрази).
 */
export function useCommand<T>(
  id: string,
  input: unknown,
  opts?: { once?: boolean; keepPrevious?: boolean; skip?: boolean },
): Query<T> {
  const ws = useWorkspace();
  const { invoke } = ws;
  const version = opts?.once ? 0 : ws.version;
  const skip = opts?.skip ?? false;
  const key = JSON.stringify(input ?? {});
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T }
  >({ status: "loading" });
  const [keep, setKeep] = useState<{ key: string; data: T } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` — серіалізований input; version і attempt — тригери перечитування
  useEffect(() => {
    if (skip) return;
    let alive = true;
    setState((s) => (s.status === "error" ? { status: "loading" } : s));
    invoke<T>(id, JSON.parse(key)).then(
      (data) => {
        if (!alive) return;
        setState({ status: "ready", data });
        setKeep({ key, data });
      },
      (e: unknown) => {
        // Нотатки немає (перейменовано / переміщено / видалено, поки екран ще відкритий) —
        // звичайний стан екрана «не знайдено», а не збій.
        if (e instanceof NotesError && e.code === "not_found")
          console.warn(`workspace: ${id}: ${e.message}`);
        else console.error(`workspace: ${id} failed`, e);
        if (alive) setState({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [id, key, version, attempt, invoke, skip]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  if (state.status === "error") return { ...state, retry };
  if (keep && (keep.key === key || opts?.keepPrevious)) {
    return { status: "ready", data: keep.data, retry };
  }
  return { status: "loading", retry };
}
