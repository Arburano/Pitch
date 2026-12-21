import { CommandError, Registry } from "@study/commands";
import { getMeta, openStore, setMeta } from "@study/db";
import {
  type AccountWithBalance,
  addDays,
  type Category,
  createMarketData,
  defaultChains,
  deviceTimeZone,
  type FinanceCtx,
  FinanceError,
  type FinanceSettings,
  type FxSource,
  financeCommands,
  type Holding,
  ratesFromMarket,
  type SettleResult,
  type TxListResult,
} from "@study/finance-module";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { type FilesHost, getPlatform } from "../platform";
import type { FinanceNotify } from "../platform/notify";
import { DEMO_SAVINGS, DEMO_SUBS, demoBudgets, demoPlan } from "./demo";
import { todayLocal } from "./format";
import { createSyncController, SYNC_INTERVAL_MS, type SyncController } from "./sync";

export interface Finance {
  /** Виклик команди `finance.*` як користувач (без пропозицій). */
  invoke<T>(id: string, input?: unknown): Promise<T>;
  /** Зростає після кожної зміни — запити перечитуються. */
  version: number;
  /** Виконати мутацію й перечитати екрани. */
  mutate<T>(id: string, input?: unknown): Promise<T>;
  /** Перечитати екрани без мутації (після оновлення котирувань; працює й у режимі перегляду). */
  reload(): void;
  mock: boolean;
  /** Відкрито в іншій вкладці — лише перегляд. */
  readOnly: boolean;
  /** Шторка сповіщень пристрою (нагадування про підписки); null — немає. */
  notify: FinanceNotify | null;
  /** Що записав `finance.sub.settle` на старті; null — не запускався (лише перегляд/помилка). */
  startup: SettleResult | null;
  /** Синхронізація через GAS (лише `fin_*`). */
  sync: SyncController;
  /** Експорт і відновлення. */
  files: FilesHost;
  /** Ринок (котирування, курси) доступний на цьому пристрої. */
  market: boolean;
}

/** Зміна в режимі «лише читання» (база відкрита в іншій вкладці). */
export class ReadOnlyError extends Error {
  constructor() {
    super("The database is open in another tab: read-only here");
    this.name = "ReadOnlyError";
  }
}

/** Маркер у `local_meta`: демо-дані вже засіяні (пишеться в тій самій транзакції). */
export const DEMO_SEEDED = "finance_demo_seeded";
/** Маркер демо-заощаджень (F8): бази, засіяні до F8, отримують їх окремо. */
export const DEMO_SAVINGS_SEEDED = "finance_demo_savings_seeded";

type Boot =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; finance: Omit<Finance, "version" | "mutate" | "reload"> };

const FinanceContext = createContext<Finance | null>(null);

/** Текст помилки для людини: повідомлення команди без стеку. */
export function errorMessage(e: unknown): string {
  if (e instanceof FinanceError || e instanceof CommandError) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

async function seedDemo(invoke: <T>(id: string, input?: unknown) => Promise<T>) {
  const cats = await invoke<Category[]>("finance.category.list", {});
  const accounts = await invoke<AccountWithBalance[]>("finance.account.list", {});
  const card = accounts[0]?.id;
  const cash = (
    await invoke<{ id: string }>("finance.account.add", {
      name: "Готівка",
      kind: "cash",
      icon: "payments",
      openingBalanceMinor: 1_500_000,
    })
  ).id;
  if (card) {
    await invoke("finance.account.update", { id: card, openingBalanceMinor: 24_000_000 });
  }
  for (const tx of demoPlan(todayLocal())) {
    const category = cats.find((c) => c.kind === tx.kind && c.name === tx.category);
    await invoke("finance.tx.add", {
      kind: tx.kind,
      amountMinor: tx.amountMinor,
      occurredAt: tx.date,
      ...(category ? { categoryId: category.id } : {}),
      ...(tx.title ? { title: tx.title } : {}),
      ...(tx.tag ? { tag: tx.tag } : {}),
      ...(tx.account === "cash" ? { accountId: cash } : card ? { accountId: card } : {}),
    });
  }
  // Зняття готівки — приклад переказу між своїми рахунками.
  if (card) {
    await invoke("finance.tx.add", {
      kind: "transfer",
      accountId: card,
      toAccountId: cash,
      amountMinor: 200_000,
      occurredAt: `${todayLocal().slice(0, 7)}-01`,
    });
  }
  for (const b of demoBudgets(todayLocal())) {
    await invoke("finance.budget.set", { month: b.month, limitMinor: b.totalMinor });
    for (const [name, limitMinor] of Object.entries(b.categories)) {
      const category = cats.find((c) => c.kind === "expense" && c.name === name);
      if (category) {
        await invoke("finance.budget.set", { month: b.month, categoryId: category.id, limitMinor });
      }
    }
  }
  const subsCat = cats.find((c) => c.kind === "expense" && c.name === "Підписки")?.id;
  const today = todayLocal();
  for (const s of DEMO_SUBS) {
    await invoke("finance.sub.add", {
      title: s.title,
      amountMinor: s.amountMinor,
      currency: s.currency,
      period: s.period,
      nextChargeOn: addDays(today, s.inDays),
      ...(s.active === false ? { active: false } : {}),
      ...(subsCat ? { categoryId: subsCat } : {}),
      ...(card ? { accountId: card } : {}),
    });
  }
}

/** Брокер (5 позицій), два депозити й крипто-гаманець (BTC, ETH) — демо екрана «Заощадження». */
async function seedSavings(invoke: <T>(id: string, input?: unknown) => Promise<T>) {
  const existing = await invoke<Holding[]>("finance.holding.list", {});
  if (existing.length > 0) return;
  const today = todayLocal();
  for (const a of DEMO_SAVINGS.accounts) {
    const acc = await invoke<{ id: string }>("finance.account.add", {
      name: a.name,
      kind: a.kind,
      currency: a.currency,
      icon: a.icon,
      openingBalanceMinor: a.openingBalanceMinor,
      ...(a.institution ? { institution: a.institution } : {}),
      ...(a.rateBp ? { rateBp: a.rateBp } : {}),
      ...(a.maturesInMonths ? { maturesOn: addDays(today, a.maturesInMonths * 30) } : {}),
    });
    for (const h of a.holdings ?? []) {
      await invoke("finance.holding.add", { accountId: acc.id, ...h });
    }
  }
}

async function boot(): Promise<Omit<Finance, "version" | "mutate" | "reload">> {
  const platform = await getPlatform();
  const sql = await platform.openSql();
  const store = await openStore(sql.executor, { deviceKind: platform.deviceKind });
  // Джерело курсів (налаштування fxSource) читається при кожному запиті курсу.
  let fxSource: FxSource = "nbu";
  // Ринок: кеш на день у fin_market_cache; курси для операцій/підписок/аналітики — з нього ж.
  const market = platform.http
    ? createMarketData({
        store,
        chains: defaultChains(platform.http, () => fxSource),
        now: () => new Date(),
        timeZone: deviceTimeZone(),
      })
    : undefined;
  const rates = market ? ratesFromMarket(market, () => fxSource) : platform.rates;
  const ctx: FinanceCtx = {
    store,
    now: () => new Date(),
    ...(market ? { market } : {}),
    ...(rates ? { rates } : {}),
  };
  const registry = new Registry(financeCommands);
  const run = async <T,>(id: string, input: unknown = {}): Promise<T> => {
    const r = await registry.invoke(id, input, ctx, { caller: "user" });
    if (r.status !== "done") throw new Error(`${id} was not applied`);
    return r.output as T;
  };
  const readFx = async () => {
    fxSource = (await run<FinanceSettings>("finance.settings.get")).fxSource;
  };
  const invoke = async <T,>(id: string, input: unknown = {}): Promise<T> => {
    const out = await run<T>(id, input);
    // Налаштування могли змінити джерело курсів (і після відновлення з копії теж).
    if (id === "finance.settings.set" || id === "finance.backup.import") await readFx();
    return out;
  };
  if (!sql.readOnly) {
    // Setup і демо — одна транзакція з маркером: reload посеред сіду не лишає півбази.
    await sql.transaction(async () => {
      await invoke("finance.setup", {});
      if (!platform.mock || (await getMeta(store.db, DEMO_SEEDED))) return;
      // Старі бази без маркера, де вже є операції, не засіваємо вдруге.
      const existing = await invoke<TxListResult>("finance.tx.list", { limit: 1 });
      if (existing.count === 0) await seedDemo(invoke);
      await setMeta(store.db, DEMO_SEEDED, new Date().toISOString());
    });
    if (platform.mock && !(await getMeta(store.db, DEMO_SAVINGS_SEEDED))) {
      await sql.transaction(async () => {
        await seedSavings(invoke);
        await setMeta(store.db, DEMO_SAVINGS_SEEDED, new Date().toISOString());
      });
    }
  }
  // Пропущені списання підписок (дата вже минула) — окремо від setup: збій не блокує старт.
  let startup: SettleResult | null = null;
  if (!sql.readOnly) {
    try {
      startup = await invoke<SettleResult>("finance.sub.settle", {});
    } catch (e) {
      console.error("finance: settling subscriptions failed", e);
    }
  }
  const notify = await platform.notify().catch((e: unknown) => {
    console.warn("finance: notifications are unavailable", e);
    return null;
  });
  await readFx().catch((e: unknown) => console.warn("finance: could not read settings", e));
  const sync = createSyncController({
    store,
    secrets: platform.secrets,
    transport: (url) => platform.syncTransport(url),
    readOnly: sql.readOnly,
  });
  // Чужі зміни могли змінити й налаштування (джерело курсів).
  sync.onPulled(() => void readFx().catch(() => {}));
  await sync.load().catch((e: unknown) => console.warn("finance: could not read sync settings", e));
  return {
    invoke,
    mock: platform.mock,
    readOnly: sql.readOnly,
    notify,
    startup,
    sync,
    files: platform.files,
    market: Boolean(market),
  };
}

let booting: Promise<Omit<Finance, "version" | "mutate" | "reload">> | null = null;

export function FinanceProvider({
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
      (finance) => alive && setState({ status: "ready", finance }),
      (e: unknown) => {
        console.error("finance: could not open the database", e);
        booting = null;
        if (alive) setState({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const ready = state.status === "ready" ? state.finance : null;
  // Синхронізація: одразу після старту й щогодини, поки застосунок відкритий; чужі зміни —
  // перечитати екрани. Не налаштовано — syncNow нічого не робить.
  useEffect(() => {
    if (!ready) return;
    const off = ready.sync.onPulled(() => setVersion((v) => v + 1));
    void ready.sync.syncNow();
    const timer = setInterval(() => void ready.sync.syncNow(), SYNC_INTERVAL_MS);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [ready]);
  const mutate = useCallback(
    async <T,>(id: string, input?: unknown) => {
      if (!ready) throw new Error("Database is not open yet");
      if (ready.readOnly) throw new ReadOnlyError();
      const out = await ready.invoke<T>(id, input);
      setVersion((v) => v + 1);
      void ready.sync.refreshPending().catch(() => {});
      return out;
    },
    [ready],
  );
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const value = useMemo(
    () => (ready ? { ...ready, version, mutate, reload } : null),
    [ready, version, mutate, reload],
  );
  if (state.status !== "ready" || !value) return <>{fallback(state as never)}</>;
  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance(): Finance {
  const v = useContext(FinanceContext);
  if (!v) throw new Error("useFinance must be used inside <FinanceProvider>");
  return v;
}

export type Query<T> =
  | { status: "loading"; data?: undefined; retry(): void }
  | { status: "error"; message: string; data?: undefined; retry(): void }
  | { status: "ready"; data: T; retry(): void };

/**
 * Читання через команду; перечитується, коли змінились `input` або відбулася мутація.
 * `once` — прочитати один раз (форма: після видалення запис уже не існує).
 */
export function useCommand<T>(id: string, input: unknown, opts?: { once?: boolean }): Query<T> {
  const finance = useFinance();
  const { invoke } = finance;
  const version = opts?.once ? 0 : finance.version;
  const key = JSON.stringify(input ?? {});
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T }
  >({ status: "loading" });
  const [keep, setKeep] = useState<{ key: string; data: T } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` — серіалізований input; version і attempt — тригери перечитування
  useEffect(() => {
    let alive = true;
    setState((s) => (s.status === "error" ? { status: "loading" } : s));
    invoke<T>(id, JSON.parse(key)).then(
      (data) => {
        if (!alive) return;
        setState({ status: "ready", data });
        setKeep({ key, data });
      },
      (e: unknown) => {
        console.error(`finance: ${id} failed`, e);
        if (alive) setState({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [id, key, version, attempt, invoke]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  if (state.status === "error") return { ...state, retry };
  // Поки читаємо новий input — показуємо скелетон, а не дані попереднього місяця.
  if (state.status === "ready" && keep?.key === key)
    return { status: "ready", data: keep.data, retry };
  return { status: "loading", retry };
}
