import { CommandError, Registry } from "@study/commands";
import { getMeta, openStore, setMeta } from "@study/db";
import {
  createPlan,
  demoteDefaultSettings,
  deviceTimeZone,
  repos,
  SPORT_SYNC_TABLES,
  type SportCtx,
  SportError,
  sportCommands,
} from "@study/sport-module";
import { createSyncController, type SyncController } from "@study/sync";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { getPlatform, type RestAlarmHost } from "../platform";
import { DEMO_DAYS, demoHistory, demoPlanDraft, demoStartDate } from "./demo";
import { todayLocal } from "./format";

export type Invoke = <T>(id: string, input?: unknown) => Promise<T>;

export interface Sport {
  /** Виклик команди `sport.*` як користувач (без пропозицій). */
  invoke: Invoke;
  /** Зростає після кожної зміни — запити перечитуються. */
  version: number;
  /** Виконати мутацію й перечитати екрани. */
  mutate: Invoke;
  mock: boolean;
  /** Відкрито в іншій вкладці — лише перегляд. */
  readOnly: boolean;
  restAlarm: RestAlarmHost;
  sync: SyncController;
}

/** Зміна в режимі «лише читання» (база відкрита в іншій вкладці). */
export class ReadOnlyError extends Error {
  constructor() {
    super("The database is open in another tab: read-only here");
    this.name = "ReadOnlyError";
  }
}

/** Адреса конектора — у `local_meta` цього пристрою (ключ — у системному сховищі). */
const SYNC_URL_META = "sport_sync_url";

/** Маркер у `local_meta`: демо-дані вже засіяні (пишеться в тій самій транзакції). */
export const DEMO_SEEDED = "sport_demo_seeded";

type Booted = Omit<Sport, "version" | "mutate">;
type Boot =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; sport: Booted };

const SportContext = createContext<Sport | null>(null);

/** Текст помилки для людини: повідомлення команди без стеку. */
export function errorMessage(e: unknown): string {
  if (e instanceof SportError || e instanceof CommandError) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Мс UTC локального часу `minutes` від півночі дати (пояс пристрою). */
function localMs(date: string, minutes: number): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60).getTime();
}

/**
 * Демо: план через `createPlan` + `sport.plan.activate`, історія — через репозиторії модуля
 * (rev + sync_outbox як у командах) з підміненим годинником, щоб час тренувань і підходів був
 * у минулому. Командою кожен підхід перечитував би всю історію — сід тривав би секунди.
 */
export async function seedDemo(
  ctx: SportCtx,
  invoke: Invoke,
  clock: { at: number | null },
  today: string,
): Promise<void> {
  const plan = await createPlan(ctx, demoPlanDraft());
  await invoke("sport.plan.activate", { id: plan.id, startDate: demoStartDate(today) });
  await invoke("sport.exercise.update", {
    key: DEMO_DAYS[0]?.items[0]?.key,
    notes: "Лопатки зведені, пауза на грудях у робочих.",
  });
  const r = repos(ctx);
  const tz = ctx.timeZone ?? deviceTimeZone();
  const byKey = new Map(plan.days.map((d) => [d.key, d]));
  try {
    for (const w of demoHistory(today)) {
      const day = byKey.get(w.dayKey);
      if (!day) continue;
      const startedAt = localMs(w.date, w.startMin);
      clock.at = startedAt;
      const workout = await r.workouts.insert({
        planId: plan.id,
        dayId: day.id,
        weekIndex: w.week,
        title: day.nameUk ?? day.name,
        localDate: w.date,
        timeZone: tz,
        startedAt: w.status === "done" ? startedAt : null,
        endedAt: null,
        status: w.status === "done" ? "active" : "skipped",
        sessionRpe: null,
        note: null,
        source: "session",
      });
      for (const [ord, s] of w.sets.entries()) {
        clock.at = startedAt + s.atMin * 60_000;
        await r.sets.insert({
          workoutId: workout.id,
          exerciseKey: s.exerciseKey,
          planItemId: day.items[s.item]?.id ?? null,
          ord,
          kind: s.kind,
          groupLabel: s.groupLabel,
          loadG: s.loadG,
          reps: s.reps,
          durationS: null,
          distanceM: null,
          rir: s.rir,
          bodyweightG: null,
          completedAt: clock.at,
        });
      }
      if (w.status === "done") {
        clock.at = startedAt + w.durationMin * 60_000;
        await r.workouts.update(workout.id, {
          status: "done",
          endedAt: clock.at,
          sessionRpe: w.rpe,
          note: w.note,
        });
      }
    }
  } finally {
    clock.at = null;
  }
}

async function boot(): Promise<Booted> {
  const platform = await getPlatform();
  const sql = await platform.openSql();
  // Годинник із підміною: лише сід демо пише «минулі» рядки, інакше — справжній час.
  const clock: { at: number | null } = { at: null };
  const now = () => clock.at ?? Date.now();
  const store = await openStore(sql.executor, { deviceKind: platform.deviceKind, now });
  const ctx: SportCtx = { store, now: () => new Date(now()) };
  const registry = new Registry(sportCommands);
  const invoke = async <T,>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error(`${id} was not applied`);
    return r.output as T;
  };
  if (!sql.readOnly) {
    // Setup і демо — одна транзакція з маркером: reload посеред сіду не лишає півбази.
    await sql.transaction(async () => {
      await invoke("sport.setup", {});
      if (!platform.mock || (await getMeta(store.db, DEMO_SEEDED))) return;
      const plans = await invoke<unknown[]>("sport.plan.list", {});
      if (plans.length === 0) await seedDemo(ctx, invoke, clock, todayLocal());
      await setMeta(store.db, DEMO_SEEDED, new Date().toISOString());
    });
  }
  if (!sql.readOnly) {
    await demoteDefaultSettings(ctx).catch((e: unknown) =>
      console.warn("sport: could not prepare the default settings", e),
    );
  }
  const memory = new Map<string, string>();
  const sync = createSyncController({
    app: "sport",
    store,
    urlMeta: SYNC_URL_META,
    tables: SPORT_SYNC_TABLES,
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
  await sync
    .load()
    .catch((e: unknown) => console.warn("sport: could not read sync settings", errorMessage(e)));
  return {
    invoke,
    mock: platform.mock,
    readOnly: sql.readOnly,
    restAlarm: platform.restAlarm,
    sync,
  };
}

let booting: Promise<Booted> | null = null;

export function SportProvider({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: (state: { status: "loading" } | { status: "error"; message: string }) => ReactNode;
}) {
  const [state, setState] = useState<Boot>({ status: "loading" });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    booting ??= boot();
    booting.then(
      (sport) => alive && setState({ status: "ready", sport }),
      (e: unknown) => {
        console.error("sport: could not open the database", e);
        booting = null;
        if (alive) setState({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  const ready = state.status === "ready" ? state.sport : null;
  // Чужі зміни — перечитати екрани.
  useEffect(() => ready?.sync.onPulled(() => setVersion((v) => v + 1)), [ready]);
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
  const value = useMemo(
    () => (ready ? { ...ready, version, mutate } : null),
    [ready, version, mutate],
  );
  if (state.status !== "ready" || !value) return <>{fallback(state as never)}</>;
  return <SportContext.Provider value={value}>{children}</SportContext.Provider>;
}

export function useSport(): Sport {
  const v = useContext(SportContext);
  if (!v) throw new Error("useSport must be used inside <SportProvider>");
  return v;
}

export type Query<T> =
  | { status: "loading"; data?: undefined; retry(): void }
  | { status: "error"; message: string; data?: undefined; retry(): void }
  | { status: "ready"; data: T; retry(): void };

/**
 * Читання через команду; перечитується, коли змінились `input` або відбулася мутація.
 * `input === null` — не читати (залежний запит ще не має даних).
 */
export function useCommand<T>(id: string, input: unknown): Query<T> {
  const { invoke, version } = useSport();
  const key = input === null ? null : JSON.stringify(input ?? {});
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T }
  >({ status: "loading" });
  const [keep, setKeep] = useState<{ key: string; data: T } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` — серіалізований input; version і attempt — тригери перечитування
  useEffect(() => {
    if (key === null) return;
    let alive = true;
    setState((s) => (s.status === "error" ? { status: "loading" } : s));
    invoke<T>(id, JSON.parse(key)).then(
      (data) => {
        if (!alive) return;
        setState({ status: "ready", data });
        setKeep({ key, data });
      },
      (e: unknown) => {
        console.error(`sport: ${id} failed`, e);
        if (alive) setState({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [id, key, version, attempt, invoke]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  if (state.status === "error") return { ...state, retry };
  if (state.status === "ready" && keep && keep.key === key) {
    return { status: "ready", data: keep.data, retry };
  }
  return { status: "loading", retry };
}
