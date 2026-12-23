import { and, asc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { wsAppSession } from "./schema";
import type { LocalStore } from "./store";

/**
 * Сеанси застосунків (`ws_app_session`, W8j) — приватна локальна таблиця пристрою: поза
 * `SYNCED_TABLES` і `sync_outbox`, тому не через `createRepository`, а через ці функції.
 */
export interface AppSessionRow {
  pkg: string;
  label: string;
  /** Мс UTC. */
  startMs: number;
  endMs: number;
}

const CHUNK = 100;
const chunks = <T>(xs: readonly T[]): T[][] =>
  Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) =>
    xs.slice(i * CHUNK, (i + 1) * CHUNK),
  );

/** Об'єднати сеанси одного застосунку, що перетинаються або торкаються; назва — з пізнішого в списку. */
function union(rows: readonly AppSessionRow[]): AppSessionRow[] {
  const byPkg = new Map<string, AppSessionRow[]>();
  for (const r of rows) {
    const list = byPkg.get(r.pkg);
    if (list) list.push(r);
    else byPkg.set(r.pkg, [r]);
  }
  const out: AppSessionRow[] = [];
  for (const list of byPkg.values()) {
    const label = (list.at(-1) as AppSessionRow).label;
    let last: AppSessionRow | undefined;
    for (const r of [...list].sort((a, b) => a.startMs - b.startMs)) {
      if (last && r.startMs <= last.endMs) last.endMs = Math.max(last.endMs, r.endMs);
      else {
        last = { ...r, label };
        out.push(last);
      }
    }
  }
  return out;
}

/**
 * Зберегти сеанси. Повторний імпорт того самого або частково перекритого діапазону нічого не
 * дублює: сеанс зливається зі збереженими сеансами цього застосунку, які він перетинає. Нічого
 * не вкорочується й не видаляється, бо система вже могла забути старі події.
 * Повертає кількість рядків, які додано або змінено.
 */
export async function upsertAppSessions(
  store: LocalStore,
  sessions: readonly AppSessionRow[],
): Promise<number> {
  const valid = sessions.filter((s) => s.pkg !== "" && s.endMs > s.startMs);
  if (!valid.length) return 0;
  const { db } = store;
  const from = valid.reduce((a, s) => Math.min(a, s.startMs), Number.POSITIVE_INFINITY);
  const to = valid.reduce((a, s) => Math.max(a, s.endMs), Number.NEGATIVE_INFINITY);
  const pkgs = new Set(valid.map((s) => s.pkg));
  // Межі включно: сеанс, що продовжується рівно з кінця попереднього імпорту, — той самий.
  const stored = (
    await db
      .select()
      .from(wsAppSession)
      .where(and(lt(wsAppSession.startMs, to + 1), gt(wsAppSession.endMs, from - 1)))
      .all()
  ).filter((r) => pkgs.has(r.pkg));

  const key = (r: AppSessionRow) => `${r.pkg}\n${r.startMs}`;
  const before = new Map(stored.map((r) => [key(r), r]));
  const merged = union([...stored, ...valid]);
  const after = new Set(merged.map(key));
  const changed = merged.filter((r) => {
    const old = before.get(key(r));
    return !old || old.endMs !== r.endMs || old.label !== r.label;
  });
  const gone = stored.filter((r) => !after.has(key(r)));
  if (!changed.length) return 0;

  const inserts = chunks(changed).map((part) =>
    db
      .insert(wsAppSession)
      .values(part)
      .onConflictDoUpdate({
        target: [wsAppSession.pkg, wsAppSession.startMs],
        set: {
          endMs: sql`max(${wsAppSession.endMs}, excluded.end_ms)`,
          label: sql`excluded.label`,
        },
      }),
  );
  const deletes = [...pkgs].flatMap((pkg) =>
    chunks(gone.filter((r) => r.pkg === pkg)).map((part) =>
      db.delete(wsAppSession).where(
        and(
          eq(wsAppSession.pkg, pkg),
          inArray(
            wsAppSession.startMs,
            part.map((r) => r.startMs),
          ),
        ),
      ),
    ),
  );
  const [first, ...rest] = [...inserts, ...deletes];
  if (first) await db.batch([first, ...rest]);
  return changed.length;
}

/** Сеанси, що перетинають [fromMs, toMs), за часом початку (не обрізані). */
export async function listAppSessions(
  store: LocalStore,
  fromMs: number,
  toMs: number,
): Promise<AppSessionRow[]> {
  return store.db
    .select()
    .from(wsAppSession)
    .where(and(lt(wsAppSession.startMs, toMs), gt(wsAppSession.endMs, fromMs)))
    .orderBy(asc(wsAppSession.startMs), asc(wsAppSession.pkg))
    .all();
}

/** Видалити (фізично — таблиця локальна) сеанси, що закінчились до `beforeMs`. */
export async function pruneAppSessions(store: LocalStore, beforeMs: number): Promise<number> {
  const old = await store.db
    .select({ n: sql<number>`count(*)` })
    .from(wsAppSession)
    .where(lt(wsAppSession.endMs, beforeMs))
    .get();
  const n = old?.n ?? 0;
  if (n) await store.db.delete(wsAppSession).where(lt(wsAppSession.endMs, beforeMs));
  return n;
}
