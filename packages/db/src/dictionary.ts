import { lemmaCandidates, phraseCandidates } from "@study/core";
import type { SqlExecutor, SqlQuery } from "./executor";
import { getMeta, type LocalStore, META, setMeta } from "./store";

/**
 * Офлайн-словник: імпорт пакета `dict-en` (JSONL, див. scripts/build-dictionary.mjs) у локальні
 * таблиці `dictionary_entry` / `dictionary_form` і пошук слова з урахуванням форм і фраз.
 */
export interface DictionaryInfo {
  /** Коли пакет зібрано (ISO). */
  built: string;
  entries: number;
  forms: number;
}

export interface DictionarySense {
  pos: string;
  glosses: string[];
  translations: string[];
}

export interface DictionaryHit {
  /** Слово чи фраза статті (лема): catch, give up. */
  word: string;
  ipa: string | null;
  rank: number | null;
  senses: DictionarySense[];
  /** Як знайдено: точне слово, форма з Wiktionary, правило, фраза з наступними словами. */
  via: "exact" | "form" | "rule" | "phrase";
}

interface EntryLine {
  w: string;
  p: string;
  g: string[];
  i?: string;
  t?: string[];
  f?: string[];
  r?: number;
}

const BATCH = 400;
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

function parseLine(line: string): EntryLine | { w: string; of: string[] } | null {
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.w !== "string") return null;
  if (strings(o.of)) return { w: o.w, of: o.of };
  if (typeof o.p !== "string" || !strings(o.g)) return null;
  return {
    w: o.w,
    p: o.p,
    g: o.g,
    i: typeof o.i === "string" ? o.i : undefined,
    t: strings(o.t) ? o.t : undefined,
    f: strings(o.f) ? o.f : undefined,
    r: typeof o.r === "number" ? o.r : undefined,
  };
}

function insertMany(table: string, columns: string[], rows: unknown[][], ignore = false): SqlQuery {
  const one = `(${columns.map(() => "?").join(",")})`;
  return {
    sql: `INSERT ${ignore ? "OR IGNORE " : ""}INTO ${table} (${columns.join(",")}) VALUES ${rows.map(() => one).join(",")}`,
    params: rows.flat(),
    method: "run",
  };
}

const run = (sql: string): SqlQuery => ({ sql, params: [], method: "run" });

/**
 * Замінює словник вмістом пакета. Перший рядок — заголовок {v, source, built}.
 * Поки імпорт не завершився, `dictionaryInfo` повертає null (словник «не встановлено»).
 */
export async function importDictionary(
  store: LocalStore,
  lines: AsyncIterable<string>,
  onProgress?: (entries: number) => void,
): Promise<DictionaryInfo> {
  const sql = store.executor;
  await sql.batch([
    run(`DELETE FROM local_meta WHERE key = '${META.dictionary}'`),
    run("DELETE FROM dictionary_entry"),
    run("DELETE FROM dictionary_form"),
  ]);
  let built: string | null = null;
  let entries: unknown[][] = [];
  let forms: unknown[][] = [];
  let entryCount = 0;
  let formCount = 0;

  const flush = async () => {
    const queries: SqlQuery[] = [];
    if (entries.length) {
      queries.push(
        insertMany(
          "dictionary_entry",
          ["word", "pos", "ipa", "glosses", "translations", "rank"],
          entries,
        ),
      );
    }
    for (let i = 0; i < forms.length; i += BATCH) {
      queries.push(
        insertMany("dictionary_form", ["form", "lemma"], forms.slice(i, i + BATCH), true),
      );
    }
    if (queries.length) await sql.batch(queries);
    entryCount += entries.length;
    formCount += forms.length;
    entries = [];
    forms = [];
    onProgress?.(entryCount);
  };

  for await (const line of lines) {
    if (!line.trim()) continue;
    if (built === null) {
      const header = JSON.parse(line) as { v?: number; built?: string };
      if (header.v !== 1 || typeof header.built !== "string") {
        throw new Error("Unsupported dictionary pack");
      }
      built = header.built;
      continue;
    }
    const row = parseLine(line);
    if (!row) continue;
    if ("of" in row) {
      for (const lemma of row.of) forms.push([row.w, lemma]);
    } else {
      entries.push([
        row.w,
        row.p,
        row.i ?? null,
        JSON.stringify(row.g),
        row.t?.length ? JSON.stringify(row.t) : null,
        row.r ?? null,
      ]);
      for (const f of row.f ?? []) forms.push([f, row.w]);
    }
    if (entries.length >= BATCH || forms.length >= BATCH * 4) await flush();
  }
  await flush();
  if (built === null) throw new Error("Empty dictionary pack");
  const info: DictionaryInfo = { built, entries: entryCount, forms: formCount };
  await setMeta(store.db, META.dictionary, JSON.stringify(info));
  return info;
}

export async function dictionaryInfo(store: LocalStore): Promise<DictionaryInfo | null> {
  const raw = await getMeta(store.db, META.dictionary);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DictionaryInfo;
  } catch {
    return null;
  }
}

export async function removeDictionary(store: LocalStore): Promise<void> {
  await store.executor.batch([
    run(`DELETE FROM local_meta WHERE key = '${META.dictionary}'`),
    run("DELETE FROM dictionary_entry"),
    run("DELETE FROM dictionary_form"),
  ]);
}

async function entriesFor(sql: SqlExecutor, words: string[]) {
  if (words.length === 0) return new Map<string, unknown[][]>();
  const { rows } = await sql.execute({
    sql: `SELECT word, pos, ipa, glosses, translations, rank FROM dictionary_entry WHERE word IN (${words.map(() => "?").join(",")}) ORDER BY id`,
    params: words,
    method: "all",
  });
  const byWord = new Map<string, unknown[][]>();
  for (const r of rows) {
    const w = String(r[0]);
    byWord.set(w, [...(byWord.get(w) ?? []), r]);
  }
  return byWord;
}

function toHit(word: string, rows: unknown[][], via: DictionaryHit["via"]): DictionaryHit {
  const parse = (v: unknown) => (typeof v === "string" ? (JSON.parse(v) as string[]) : []);
  return {
    word,
    ipa: (rows.find((r) => r[2] != null)?.[2] as string | undefined) ?? null,
    rank: (rows[0]?.[5] as number | null | undefined) ?? null,
    senses: rows.map((r) => ({
      pos: String(r[1]),
      glosses: parse(r[3]),
      translations: parse(r[4]),
    })),
    via,
  };
}

/**
 * Пошук: фраза з наступними словами (gave up → give up) → саме слово і форми з Wiktionary
 * (caught → catch) → правила (stopped → stop). `next` — наступні слова репліки, нормалізовані.
 * Повертає до трьох статей, найімовірніша — перша: «saw» → see, потім saw (пилка).
 */
export async function lookupWord(
  store: LocalStore,
  word: string,
  next: readonly string[] = [],
): Promise<DictionaryHit[]> {
  const sql = store.executor;
  const w = word.toLowerCase();

  const { rows: formRows } = await sql.execute({
    sql: "SELECT lemma FROM dictionary_form WHERE form = ?",
    params: [w],
    method: "all",
  });
  const formLemmas = formRows.map((r) => String(r[0])).filter((l) => l !== w);
  const rules = lemmaCandidates(w).slice(1);
  const heads = [...new Set([w, ...formLemmas, ...rules])];
  const phrases = [
    ...new Set(
      heads.flatMap((h) => phraseCandidates(h, next).filter((p) => p.startsWith(`${h} `))),
    ),
  ].sort((a, b) => b.split(" ").length - a.split(" ").length);

  const found = await entriesFor(sql, [...new Set([...phrases, ...heads])]);
  const hits: DictionaryHit[] = [];
  const phrase = phrases.find((p) => found.has(p));
  if (phrase) hits.push(toHit(phrase, found.get(phrase) ?? [], "phrase"));

  const exactRows = found.get(w);
  const exact = exactRows ? toHit(w, exactRows, "exact") : null;
  let lemma: DictionaryHit | null = null;
  for (const l of formLemmas) {
    const rows = found.get(l);
    if (rows) {
      lemma = toHit(l, rows, "form");
      break;
    }
  }
  if (!lemma && !exact) {
    const l = rules.find((r) => found.has(r));
    if (l) lemma = toHit(l, found.get(l) ?? [], "rule");
  }
  // Лема першою, якщо слово не набагато частіше за неї (the ≠ форма thee, а caught — форма catch).
  const rank = (h: DictionaryHit | null) => h?.rank ?? Number.POSITIVE_INFINITY;
  const lemmaFirst = lemma && (!exact || rank(exact) * 3 > rank(lemma));
  for (const h of lemmaFirst ? [lemma, exact] : [exact, lemma]) if (h) hits.push(h);
  return hits.slice(0, 3);
}

const NO_RANK = 1_000_000;

export interface WordInfo {
  lemma: string;
  /** Ранг частоти леми; null — рідкісне або поза списком. */
  rank: number | null;
}

/**
 * Лема й частота для багатьох слів одразу (цілий фільм чи пісня). Слова, яких немає в словнику
 * (імена, вигуки), у відповідь не потрапляють.
 */
export async function wordInfos(
  store: LocalStore,
  words: readonly string[],
): Promise<Map<string, WordInfo>> {
  const sql = store.executor;
  const norms = [...new Set(words.map((w) => w.toLowerCase()))];
  const select = async (column: string, from: string, keys: string[]) => {
    const out: unknown[][] = [];
    for (let i = 0; i < keys.length; i += BATCH) {
      const part = keys.slice(i, i + BATCH);
      const { rows } = await sql.execute({
        sql: `SELECT ${column} FROM ${from} IN (${part.map(() => "?").join(",")})`,
        params: part,
        method: "all",
      });
      out.push(...rows);
    }
    return out;
  };
  const lemmas = new Map<string, string[]>();
  for (const w of norms) lemmas.set(w, []);
  for (const [form, lemma] of await select("form, lemma", "dictionary_form WHERE form", norms))
    lemmas.get(String(form))?.push(String(lemma));
  const rules = new Map(norms.map((w) => [w, lemmaCandidates(w).slice(1)]));
  const all = [
    ...new Set(norms.flatMap((w) => [w, ...(lemmas.get(w) ?? []), ...(rules.get(w) ?? [])])),
  ];
  const ranks = new Map<string, number>();
  for (const [word, rank] of await select("word, rank", "dictionary_entry WHERE word", all)) {
    const value = rank === null ? NO_RANK : Number(rank);
    ranks.set(String(word), Math.min(value, ranks.get(String(word)) ?? NO_RANK));
  }

  const out = new Map<string, WordInfo>();
  for (const w of norms) {
    const formLemma = lemmas.get(w)?.find((l) => l !== w && ranks.has(l));
    const own = ranks.get(w);
    let lemma: string | undefined;
    if (formLemma !== undefined && (own === undefined || own * 3 > (ranks.get(formLemma) ?? 0)))
      lemma = formLemma;
    else if (own !== undefined) lemma = w;
    else lemma = rules.get(w)?.find((r) => ranks.has(r));
    if (lemma === undefined) continue;
    const rank = ranks.get(lemma) ?? NO_RANK;
    out.set(w, { lemma, rank: rank >= NO_RANK ? null : rank });
  }
  return out;
}
