import type { ConnectorHost } from "@study/agent-module";
import { AgentError, type ProposalView } from "@study/agent-module";
import { CommandError, Registry } from "@study/commands";
import { createRepository, getMeta, type LocalStore, openStore, schema, setMeta } from "@study/db";
import { type NotesCtx, NotesError, notesCommands } from "@study/notes-module";
import { createSyncController, type SyncController } from "@study/sync";
import {
  demoteDefaultTemplates,
  deviceTimeZone,
  MIRROR_FILE,
  type MirrorCtx,
  mirrorKeyOfTask,
  type Project,
  type TaskView,
  WORKSPACE_SYNC_TABLES,
  type WorkspaceCtx,
  WorkspaceError,
  workspaceCommands,
  workspaceMirrorCommands,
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
  type DesktopWidgetHost,
  getPlatform,
  type MigrationReport,
  type NotesFolderHost,
  type NotifyHost,
  type OpenedNotes,
  type SharedTree,
  type UpdaterHost,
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
import { FocusSync } from "./focusSync";
import { todayLocal } from "./format";
import { type RestoreReport, restoreFromFiles } from "./mirrorRestore";
import { type MirrorEvent, type MirrorRunSummary, MirrorSync, mirrorKeysFor } from "./mirrorSync";
import { relinkPlan } from "./relink";
import { UsageSync } from "./usageSync";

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
  /** Вікно-віджет на робочому столі (ПК). */
  desktopWidget: DesktopWidgetHost | null;
  /** «Оновлення» Pitch на ПК. */
  updater: UpdaterHost | null;
  connectors: ConnectorHost;
  /** Виклик як `invoke`, але з «зараз» = `at` (див. `mutateAt`). */
  invokeAt: <T>(at: number, id: string, input?: unknown) => Promise<T>;
  /** Дзеркало задач у `Задачі.md` (W8c2). */
  mirror: MirrorHost;
  /** Імпорт використання застосунків (W8j): дозвіл, стан, помилка. */
  usage: UsageSync;
  /** Синхронізація задач, часу й розмов між пристроями (GAS). */
  sync: SyncController;
  /** План поверх застосунків на час задачі (W8k): налаштування, стан служби. */
  focus: FocusSync;
}

/** Дзеркало задач у `Задачі.md`: черга, перемикач пристрою, перебудова й відновлення. */
export interface MirrorHost {
  sync: MirrorSync;
  enabled(): boolean;
  /** Перемикач пристрою (`local_meta`); увімкнення одразу синхронізує з файлами. */
  setEnabled(on: boolean): Promise<void>;
  /** Тека нотаток, де лежать `<тека проєкту>/Задачі.md` (для людини). */
  folder(): Promise<string>;
  /** Переписати всі файли з бази (рядки задач, яких немає в застосунку, зникнуть). */
  rebuild(): Promise<MirrorRunSummary>;
  /** Повернути задачі з файлів у базу (див. `mirrorRestore.ts`). */
  restore(): Promise<RestoreReport>;
  /** Події черги (тости). */
  onEvent(fn: (e: MirrorEvent) => void): () => void;
}

/** Тека нотаток і перевідкриття сховища після її зміни. */
export interface NotesFolder {
  host: NotesFolderHost;
  /** Змінити теку (`null` — типова) і перевідкрити нотатки; повертає шлях, що діє. */
  change(path: string | null): Promise<string>;
  /**
   * Android: обрати спільну теку LifeOS (SAF), перенести туди нотатки й перевідкрити сховище;
   * `null` — скасовано або це не Android.
   */
  chooseShared(): Promise<{ tree: SharedTree; report: MigrationReport } | null>;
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

type Ready = Omit<Workspace, "version" | "mutate" | "mutateAt" | "refresh"> & {
  /** Імпорт із `Задачі.md` змінив задачі — перечитати екрани. */
  setMirrorChanged(fn: () => void): void;
};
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
      ...(d.estimate ? { estimateMin: d.estimate } : {}),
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
  for (const [name, color, shape, role] of [
    ["Тренер", "red", "triangle", "Тренування й здоров'я"],
    ["Вчитель", "yellow", "square", "Навчання й мови"],
  ] as const) {
    await invoke("ws.agent.add", { name, color, shape, role });
  }
  for (const [period, title, done] of [
    ["week", "Здати курс із транзисторів", false],
    ["week", "Три тренування", true],
    ["quarter", "Випустити Pitch 1.0", false],
    ["year", "Вийти на B2 з англійської", false],
  ] as const) {
    const goal = await invoke<{ id: string }>("ws.goal.add", { period, title });
    if (done) await invoke("ws.goal.update", { id: goal.id, done: true });
  }
}

/** Демо: план Sport пн/ср/пт, ніби прийшов синхронізацією (сам Workspace `sp_*` не пише). */
async function seedSport(store: LocalStore) {
  const plan = await createRepository(store, schema.spPlan).insert({
    name: "Upper / Lower",
    nameUk: "Верх / Низ",
    source: "starter",
    status: "active",
    startDate: demoDate(todayLocal(), -28),
  });
  const days = createRepository(store, schema.spPlanDay);
  const names = [
    ["A", "Upper A", "Верх А", 1],
    ["B", "Lower", "Низ", 3],
    ["C", "Upper B", "Верх Б", 5],
  ] as const;
  for (const [ord, [key, name, nameUk, weekday]] of names.entries()) {
    await days.insert({ planId: plan.id, key, name, nameUk, ord, weekday });
  }
}

/** Демо: підписки й бюджет Finance, ніби прийшли синхронізацією (сам Workspace `fin_*` не пише). */
async function seedFinance(store: LocalStore) {
  const today = todayLocal();
  const uah = { currency: "UAH", accountId: "demo-card" };
  await createRepository(store, schema.finSetting).insert({
    key: "baseCurrency",
    value: JSON.stringify("UAH"),
  });
  const subs = createRepository(store, schema.finSubscription);
  for (const [title, amountMinor, day] of [
    ["Музика", 18_900, 1],
    ["Хмарне сховище", 4_900, 4],
    ["Інтернет", 35_000, 12],
  ] as const) {
    await subs.insert({
      ...uah,
      title,
      amountMinor,
      period: "month",
      nextChargeOn: demoDate(today, day),
    });
  }
  await createRepository(store, schema.finBudget).insert({
    month: today.slice(0, 7),
    limitMinor: 3_000_000,
  });
  await createRepository(store, schema.finTx).insert({
    ...uah,
    kind: "expense",
    title: "Продукти",
    amountMinor: 1_245_000,
    baseAmountMinor: 1_245_000,
    occurredAt: Date.now(),
    localDate: today,
  });
}

/** Демо: навчання у Study за кілька днів і недодивлене відео (сам Workspace їх не пише). */
async function seedStudy(store: LocalStore) {
  const now = Date.now();
  const activity = createRepository(store, schema.activityLog);
  for (const [daysAgo, minutes] of [
    [0, 18],
    [1, 25],
    [2, 40],
  ] as const) {
    await activity.insert({ kind: "watch", minutes, at: now - daysAgo * 86_400_000 });
  }
  const title = "Present Perfect in 12 minutes";
  const media = await createRepository(store, schema.media).insert({
    kind: "youtube",
    title,
    youtubeId: "demo",
  });
  const episode = await createRepository(store, schema.mediaEpisode).insert({
    mediaId: media.id,
    title,
    durationMs: 720_000,
  });
  await createRepository(store, schema.mediaProgress).insert({
    episodeId: episode.id,
    positionMs: 300_000,
    lastWatchedAt: now,
  });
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
  /** Відкрите сховище (з `modifiedAt`). */
  opened(): Promise<OpenedNotes>;
  /** Забути відкрите сховище (змінилась тека) — наступний виклик відкриє його заново. */
  reset(): void;
} {
  const registry = new Registry(notesCommands);
  let raw: Promise<OpenedNotes> | null = null;
  let opening: Promise<NotesCtx> | null = null;
  const openRaw = () => {
    raw ??= platform.openNotes().catch((e: unknown) => {
      raw = null;
      throw e;
    });
    return raw;
  };
  const open = () => {
    opening ??= openRaw().then(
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
    opened: openRaw,
    reset: () => {
      opening = null;
      raw = null;
    },
  };
}

/** Адреса конектора на цьому пристрої (`local_meta`, не секрет). */
export const SYNC_URL_META = "workspace_sync_url";

/** Перемикач дзеркала на цьому пристрої (`local_meta`, не синхронізується): типово увімкнено. */
export const MIRROR_ENABLED = "workspace.mirror.enabled";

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
    ...(platform.files ? { files: platform.files } : {}),
    store,
    now,
    notesCtx: notesHost.ctx,
    // Демо-модель відповідає лише без ключа (і в браузері, і на пристрої) — HostLlm.
    demo: createDemoLlm(),
    fetch: platform.fetch,
    connectors: platform.connectors,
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
  // ---------- дзеркало Задачі.md (W8c2) ----------
  const mirrorRegistry = new Registry(workspaceMirrorCommands);
  const mutating = new Set(workspaceCommands.filter((c) => c.mutates).map((c) => c.id));
  let mirrorOn = (await getMeta(store.db, MIRROR_ENABLED)) !== "0";
  const mirrorCtx = async (): Promise<MirrorCtx> => {
    const n = await notesHost.ctx();
    return {
      ...ctx,
      notes: {
        fs: n.fs,
        root: n.root,
        ensureFolder: async (name) =>
          (await notes<{ path: string }>("notes.folder.ensure", { path: name })).path,
      },
    };
  };
  const runMirror = async <T,>(id: string, input: unknown = {}): Promise<T> => {
    const r = await mirrorRegistry.invoke(id, input, await mirrorCtx(), { caller: "user" });
    if (r.status !== "done") throw new Error(`${id} was not applied`);
    return r.output as T;
  };
  const absOf = async (rel: string) => `${(await notesHost.ctx()).root.replace(/\/+$/, "")}/${rel}`;
  const readFile = async (rel: string) => {
    const n = await notesHost.ctx();
    const path = await absOf(rel);
    return (await n.fs.exists(path)) ? n.fs.readText(path) : null;
  };
  const taskExists = async (id: string) => {
    try {
      const r = await registry.invoke("ws.task.get", { id }, ctx, { caller: "user" });
      return r.status === "done";
    } catch (e) {
      if (e instanceof WorkspaceError && e.code === "not_found") return false;
      throw e;
    }
  };
  const mirrorListeners = new Set<(e: MirrorEvent) => void>();
  let onMirrorChanged: () => void = () => {};
  const mirror = new MirrorSync({
    run: runMirror,
    readFile,
    modifiedAt: async (rel) => (await notesHost.opened()).modifiedAt(await absOf(rel)),
    taskExists,
    refreshNotes: async (paths) => {
      await notes("notes.refresh", { paths });
    },
    changed: () => onMirrorChanged(),
    enabled: () => mirrorOn && !sql.readOnly,
    onEvent: (e) => {
      for (const fn of mirrorListeners) fn(e);
    },
  });
  /** Після мутації задач / проєктів — які файли переписати (дебаунс 2 с у `MirrorSync`). */
  const afterMutation = async (id: string, input: unknown, out: unknown) => {
    if (!mirror || !mirrorOn) return;
    const keys = mirrorKeysFor(id, input, out);
    if (!keys) return;
    const hasProject =
      typeof input === "object" && input !== null && "projectId" in input && id !== "ws.task.add";
    if (keys.all || hasProject) {
      mirror.schedule();
      return;
    }
    const out2: (string | null)[] = [...keys.projectIds];
    for (const t of keys.taskIds) out2.push(await mirrorKeyOfTask(ctx, t));
    mirror.schedule(out2.length ? out2 : undefined);
  };
  const scheduleAfter = (id: string, input: unknown, out: unknown) => {
    afterMutation(id, input, out).catch((e: unknown) =>
      console.warn("workspace: could not schedule the Задачі.md export", e),
    );
  };
  const invoke = async <T,>(id: string, input: unknown = {}): Promise<T> => {
    if (id === APPLY_EDITED) {
      const i = input as { id: string; input: unknown };
      // Внутрішній виклик іде через `invoke` — експорт заплановано там.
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
        // Пропозиції агента застосовуються в обхід цього `invoke` — експорт тут.
        if (proposal.command.startsWith("ws.")) scheduleAfter("agent.proposal.apply", {}, {});
      }
      // Відповідь на питання застосовує дії варіантів (напр. `ws.day.move` → ⏳ у Задачі.md).
      if (id === "agent.answer") {
        const r = out as { applied?: unknown[] };
        if (r.applied?.length) scheduleAfter("agent.proposal.apply", {}, {});
      }
      return out;
    }
    if (id.startsWith("notes.")) {
      const out = await notes<T>(id, input);
      await relink(id, input, out);
      // Правка `Задачі.md` у редакторі нотаток — одразу в задачі.
      const path = (input as { path?: unknown } | null)?.path;
      if (
        id === "notes.update" &&
        typeof path === "string" &&
        (path === MIRROR_FILE || path.endsWith(`/${MIRROR_FILE}`))
      )
        void mirror.syncFromFiles();
      return out;
    }
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error(`${id} was not applied`);
    if (mutating.has(id)) scheduleAfter(id, input, r.output);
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
        await seedSport(store);
        await seedFinance(store);
        await seedStudy(store);
      }
      await setMeta(store.db, DEMO_SEEDED, new Date().toISOString());
      await setMeta(store.db, DEMO_TIME_SEEDED, new Date().toISOString());
    });
  }
  const folder = platform.notesFolder;
  /** Нове сховище: дзеркало пише туди (стан лишається — файлів ще немає, буде експорт). */
  const reopened = () => {
    notesHost.reset();
    void mirror.syncFromFiles();
  };
  const notesFolder: NotesFolder | null = folder
    ? {
        host: folder,
        async change(path) {
          const out = await mirror.flush().then(() => folder.set(path));
          reopened();
          return out;
        },
        async chooseShared() {
          if (!folder.shared) return null;
          await mirror.flush();
          const out = await folder.shared.choose();
          if (out) reopened();
          return out;
        },
      }
    : null;
  const listFiles = async (): Promise<string[]> => {
    const n = await notesHost.ctx();
    const out: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (const e of await n.fs.list(dir ? await absOf(dir) : n.root)) {
        if (e.name.startsWith(".")) continue;
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDir) await walk(rel);
        else out.push(rel);
      }
    };
    await walk("");
    return out;
  };
  const mirrorHost: MirrorHost = {
    sync: mirror,
    enabled: () => mirrorOn,
    async setEnabled(on) {
      mirrorOn = on;
      await setMeta(store.db, MIRROR_ENABLED, on ? "1" : "0");
      if (on) void mirror.syncFromFiles();
    },
    folder: async () => (folder ? folder.display() : (await notesHost.ctx()).root),
    rebuild: () =>
      mirror.exclusive(async () => {
        const r = await runMirror<{ results: { status: string; path: string | null }[] }>(
          "ws.mirror.rebuild",
        );
        const written = r.results.filter((x) => x.status === "written" && x.path);
        await notes("notes.refresh", { paths: written.map((x) => x.path) }).catch((e: unknown) =>
          console.warn("workspace: could not refresh mirrored notes", e),
        );
        return {
          written: written.length,
          unchanged: r.results.filter((x) => x.status === "unchanged").length,
          skipped: r.results.filter((x) => x.status === "skipped").length,
          updated: 0,
          created: 0,
          conflicts: [],
          blocked: [],
        };
      }),
    restore: async () => {
      const report = await mirror.exclusive(() =>
        restoreFromFiles({
          run: async (id, input) =>
            id.startsWith("ws.mirror.") ? runMirror(id, input) : invoke(id, input),
          listFiles,
          readFile,
          writeFile: async (rel, content) => {
            const n = await notesHost.ctx();
            await n.fs.writeText(await absOf(rel), content);
          },
          taskExists,
        }),
      );
      // Файли тепер з id цієї бази — звичайна синхронізація (і зняття блокування).
      await mirror.syncFromFiles();
      onMirrorChanged();
      return report;
    },
    onEvent(fn) {
      mirrorListeners.add(fn);
      return () => mirrorListeners.delete(fn);
    },
  };
  // ---------- синхронізація (GAS) ----------
  if (!sql.readOnly) {
    await demoteDefaultTemplates(ctx).catch((e: unknown) =>
      console.warn("workspace: could not prepare the default day templates", e),
    );
  }
  const memory = new Map<string, string>();
  const sync = createSyncController({
    app: "workspace",
    store,
    urlMeta: SYNC_URL_META,
    tables: WORKSPACE_SYNC_TABLES,
    // Браузер: ключ лише в пам'яті вкладки.
    secrets: platform.secrets ?? {
      get: async (key) => memory.get(key) ?? null,
      set: async (key, value) => {
        if (value) memory.set(key, value);
        else memory.delete(key);
      },
    },
    transport: (url) => platform.syncTransport(url),
    readOnly: sql.readOnly,
  });
  sync.onPulled(() => {
    onMirrorChanged();
    // Чужі зміни — і в Задачі.md (спершу імпорт власних правок файлу, потім експорт).
    void mirror.syncFromFiles();
  });
  await sync
    .load()
    .catch((e: unknown) =>
      console.warn("workspace: could not read sync settings", errorMessage(e)),
    );
  // Старт: імпорт змінених файлів і експорт усього (не чекаємо — екрани відкриваються одразу).
  if (!sql.readOnly) void mirror.syncFromFiles();
  return {
    invoke,
    mock: platform.mock,
    readOnly: sql.readOnly,
    agentLlm: agent.llm,
    agentModels: agent.models,
    notesFolder,
    browserNotifications: platform.browserNotifications,
    notify: platform.notify,
    desktopWidget: platform.desktopWidget,
    updater: platform.updater,
    connectors: platform.connectors,
    invokeAt,
    mirror: mirrorHost,
    usage: new UsageSync({
      host: platform.usage,
      run: invoke,
      now: () => Date.now(),
      canWrite: !sql.readOnly,
    }),
    sync,
    focus: new FocusSync({ host: platform.focus, run: invoke }),
    setMirrorChanged: (fn: () => void) => {
      onMirrorChanged = fn;
    },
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
  useEffect(() => ready?.setMirrorChanged(refresh), [ready, refresh]);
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
