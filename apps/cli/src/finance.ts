import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getMeta, openStore, setMeta } from "@study/db";
import { type FinanceCtx, financeSetup, repos } from "@study/finance-module";
import { configPath } from "./config";
import { createSqliteExecutor, SqliteUnavailableError } from "./sqlite";

/** База Finance цього ПК: `LIFE_FINANCE_DB` або `finance.sqlite` поруч з `config.json`. */
export function financeDbPath(env: NodeJS.ProcessEnv = process.env): string {
  return env.LIFE_FINANCE_DB?.trim() || join(dirname(configPath(env)), "finance.sqlite");
}

/** Помилка, яку CLI показує як є (без стека) і завершується з кодом 2. */
export class FinanceCliError extends Error {
  override name = "FinanceCliError";
}

/** Маркер у `local_meta`: `finance.setup` уже виконано на цій базі. */
const SETUP_META = "finance_cli_setup";

export interface OpenedFinance {
  store: FinanceCtx["store"];
  close(): void;
}

/**
 * Відкриває власну SQLite-базу CLI (рішення 6 у docs/finance/PLAN.md): застосовує міграції
 * `@study/db` і один раз виконує `finance.setup`. `node:sqlite` вантажиться лише тут (`./sqlite`),
 * тож на старому Node падають тільки команди Finance і з зрозумілим повідомленням.
 */
export async function openFinance(
  path: string,
  opts: { timeZone?: string; now?: () => number } = {},
): Promise<OpenedFinance> {
  let executor: ReturnType<typeof createSqliteExecutor>;
  try {
    if (path !== ":memory:") await mkdir(dirname(path), { recursive: true });
    executor = createSqliteExecutor(path);
  } catch (e) {
    throw e instanceof SqliteUnavailableError ? new FinanceCliError(e.message) : e;
  }
  try {
    const store = await openStore(executor, {
      deviceKind: "pc",
      ...(opts.now ? { now: opts.now } : {}),
    });
    if ((await getMeta(store.db, SETUP_META)) === null) {
      const ctx: FinanceCtx = {
        store,
        now: () => new Date(store.now()),
        ...(opts.timeZone ? { timeZone: opts.timeZone } : {}),
      };
      await financeSetup.run(financeSetup.input.parse({}), ctx);
      await setMeta(store.db, SETUP_META, new Date(store.now()).toISOString());
    }
    return { store, close: () => executor.close() };
  } catch (e) {
    executor.close();
    throw e;
  }
}

/** Заглушка `store` для ctx, коли база Finance не відкрита: падає при першому зверненні. */
export function unavailableStore(cause: unknown): FinanceCtx["store"] {
  return new Proxy({} as FinanceCtx["store"], {
    get() {
      throw cause ?? new Error("Finance database is not open");
    },
  });
}

/** Прапорці з назвою → прапорці з id, які приймають команди `finance.*`. */
const NAME_FLAGS = {
  account: { target: "account-id", what: "account" },
  "to-account": { target: "to-account-id", what: "account" },
  category: { target: "category-id", what: "category" },
} as const;
type NameFlag = keyof typeof NAME_FLAGS;

const isNameFlag = (k: string): k is NameFlag => Object.hasOwn(NAME_FLAGS, k);
const norm = (s: string) => s.trim().toLocaleLowerCase("uk");

interface Named {
  id: string;
  name: string;
  archived: boolean;
  kind?: string;
}

function pick(list: Named[], value: string, what: string, kind: string | undefined): string {
  const byId = list.find((x) => x.id === value);
  if (byId) return byId.id;
  const pool = kind ? list.filter((x) => x.kind === kind) : list;
  let hits = pool.filter((x) => norm(x.name) === norm(value));
  if (hits.length > 1) {
    const active = hits.filter((x) => !x.archived);
    if (active.length > 0) hits = active;
  }
  const label = (x: Named) =>
    `${x.name}${x.kind ? ` (${x.kind})` : ""}${x.archived ? " [archived]" : ""}`;
  if (hits.length === 1 && hits[0]) return hits[0].id;
  if (hits.length > 1) {
    throw new FinanceCliError(
      `"${value}" matches several ${what === "account" ? "accounts" : "categories"}: ${hits
        .map((x) => `${label(x)} = ${x.id}`)
        .join("; ")}. Pass --kind or the id (--${what}-id).`,
    );
  }
  const options = pool.filter((x) => !x.archived).map(label);
  throw new FinanceCliError(
    `Unknown ${what} "${value}"${kind ? ` for ${kind}` : ""}. Options: ${
      options.length > 0 ? options.join(", ") : "none"
    }.`,
  );
}

/**
 * `life finance … --account Картка --category Продукти` → `--account-id <id> --category-id <id>`.
 * Назви без урахування регістру; точний id теж приймається. Категорія шукається серед `--kind`
 * (для `tx add` типово expense), бо «Інше» є і серед витрат, і серед доходів.
 */
export async function resolveFinanceNames(argv: string[], ctx: FinanceCtx): Promise<string[]> {
  const out: string[] = [];
  const pending: { index: number; flag: NameFlag; value: string }[] = [];
  const path: string[] = [];
  let kind: string | undefined;
  const given = new Set<string>();
  let seenFlag = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (!arg.startsWith("--")) {
      if (!seenFlag) path.push(arg);
      out.push(arg);
      continue;
    }
    seenFlag = true;
    const eq = arg.indexOf("=");
    const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    const hasNext = i + 1 < argv.length && !(argv[i + 1] ?? "").startsWith("--");
    if (key === "kind") kind = eq === -1 ? (hasNext ? argv[i + 1] : undefined) : arg.slice(eq + 1);
    if (!isNameFlag(key)) {
      given.add(key);
      out.push(arg);
      continue;
    }
    let value: string;
    if (eq !== -1) value = arg.slice(eq + 1);
    else if (hasNext) value = argv[++i] ?? "";
    else throw new FinanceCliError(`--${key} needs a name`);
    pending.push({ index: out.length, flag: key, value });
    out.push("", "");
  }
  if (pending.length === 0) return argv;
  for (const p of pending) {
    if (given.has(NAME_FLAGS[p.flag].target)) {
      throw new FinanceCliError(`Use either --${p.flag} or --${NAME_FLAGS[p.flag].target}`);
    }
  }
  const command = path.join(".");
  const categoryKind = kind ?? (command === "finance.tx.add" ? "expense" : undefined);
  const r = repos(ctx);
  const accounts = pending.some((p) => NAME_FLAGS[p.flag].what === "account")
    ? await r.accounts.list()
    : [];
  const categories = pending.some((p) => p.flag === "category") ? await r.categories.list() : [];
  for (const p of pending) {
    const { target, what } = NAME_FLAGS[p.flag];
    const id =
      what === "account"
        ? pick(accounts, p.value, what, undefined)
        : pick(categories, p.value, what, categoryKind);
    out[p.index] = `--${target}`;
    out[p.index + 1] = id;
  }
  return out;
}

/** Дописується до `life help finance …`: прапорці з назвами й де лежить база. */
export function financeHelp(dbPath: string): string {
  return [
    "",
    "Finance in the CLI:",
    "  --account <name>, --to-account <name>, --category <name>  names (any case) or ids instead of",
    "    --account-id / --to-account-id / --category-id; categories are matched within --kind",
    "    (tx add: expense by default).",
    `  Database: ${dbPath} (LIFE_FINANCE_DB). Time zone: device, or LIFE_TZ (IANA, e.g. Europe/Kyiv).`,
    "  Example: life finance tx add --amount 120 --category Продукти --account Картка --yes",
  ].join("\n");
}
