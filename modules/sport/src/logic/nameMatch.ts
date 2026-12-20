// Зіставлення назв вправ з плану ШІ з бібліотекою (docs/sport/plan-template.md, крок 5):
// точний збіг назви/синоніма → нормалізований (регістр, дефіси, BB/DB, однина/множина,
// порядок слів) → нечіткий (триграми, англійська й українська назва) зі штрафом за інше
// обладнання. ≥ 0,9 — автоматично, 0,5–0,9 — вибір з трьох, < 0,5 — «Створити свою».

import { normalizeText, type SearchableExercise } from "./library";

export type MatchStatus = "exact" | "auto" | "choose" | "create";

export const AUTO_MATCH = 0.9;
export const CHOOSE_MATCH = 0.5;

export interface MatchCandidate {
  key: string;
  name: string;
  nameUk: string | null;
  /** 0…1; 1 — точний збіг назви чи синоніма. */
  confidence: number;
}

export interface NameMatch {
  /** Назва з плану (як написала модель). */
  name: string;
  nameUk: string | null;
  status: MatchStatus;
  best: MatchCandidate | null;
  /** До трьох найкращих кандидатів (≥ 0,5 або найкращий, якщо нижче). */
  candidates: MatchCandidate[];
}

const ABBREV: Record<string, string> = {
  bb: "barbell",
  db: "dumbbell",
  kb: "kettlebell",
  ez: "ez",
  ohp: "overhead press",
  rdl: "romanian deadlift",
  "pull-up": "pullup",
  "chin-up": "chinup",
  "push-up": "pushup",
  // Множина «flyes» дає «flye»; у бібліотеці — «fly».
  flye: "fly",
};

const STOP = new Set(["the", "a", "an", "with", "on", "of", "and", "to", "for", "z"]);

/** Однина латинського слова: curls → curl, presses → press, pullups → pullup. */
function singular(w: string): string {
  if (!/^[a-z]+$/.test(w) || w.length <= 3) return w;
  if (/(ss|sh|ch|x)es$/.test(w)) return w.slice(0, -2);
  if (/ies$/.test(w)) return `${w.slice(0, -3)}y`;
  if (/[^s]s$/.test(w)) return w.slice(0, -1);
  return w;
}

/** Канонічні токени назви: нормалізація, скорочення, однина, без службових слів. */
export function nameTokens(name: string): string[] {
  const text = normalizeText(
    name
      .toLowerCase()
      .replace(/\b(pull|chin|push|sit)[\s-]+ups?\b/g, "$1up")
      .replace(/\be-?z\b/g, "ez"),
  );
  const out: string[] = [];
  for (const raw of text.split(" ")) {
    if (!raw || STOP.has(raw)) continue;
    const exp = ABBREV[raw] ?? raw;
    for (const w of exp.split(" ")) {
      const one = singular(w);
      out.push(ABBREV[one] ?? one);
    }
  }
  return out;
}

const canonical = (name: string) => [...nameTokens(name)].sort().join(" ");

function trigrams(s: string): Set<string> {
  const t = ` ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
}

/** Коефіцієнт Дайса за триграмами (0…1). */
export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const g of ta) if (tb.has(g)) common++;
  return (2 * common) / (ta.size + tb.size);
}

/** Слова обладнання в назві → значення `equipment` free-exercise-db. */
const EQUIPMENT_WORDS: [RegExp, string][] = [
  [/\bbarbell\b|штанг/, "barbell"],
  [/\bdumbbell\b|гантел/, "dumbbell"],
  [/\bcable\b|блок|кросовер/, "cable"],
  [/\bmachine\b|\bsmith\b|тренажер|сміт/, "machine"],
  [/\bkettlebell\b|гир/, "kettlebells"],
  [/\bband\b|резин|еспандер/, "bands"],
  [/\bez\b/, "e-z curl bar"],
];

/** Обладнання, згадане в назві (англійською чи українською), або null. */
export function equipmentInName(name: string): string | null {
  const t = nameTokens(name).join(" ");
  for (const [re, eq] of EQUIPMENT_WORDS) if (re.test(t)) return eq;
  return null;
}

/** Слова обладнання — не рух: «DB Lateral Raise» і «Lateral Raise» мають одне ядро. */
const EQUIPMENT_TOKENS = new Set([
  "barbell",
  "dumbbell",
  "cable",
  "machine",
  "smith",
  "kettlebell",
  "band",
  "ez",
]);

/** Токени руху (без обладнання). */
function coreTokens(tokens: readonly string[]): string[] {
  return tokens.filter((t) => !EQUIPMENT_TOKENS.has(t));
}

const sameWord = (a: string, b: string) =>
  a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a)));

/**
 * Частка слів руху з запиту, які є в назві кандидата. «Smith Machine Shrug» проти
 * «Smith Machine Squat» — 0 (нема «shrug»), тож схожість триграм на «Smith Machine» не виграє.
 */
function coverage(query: readonly string[], candidate: readonly string[]): number {
  if (query.length === 0) return 1;
  const joined = candidate.join("");
  let hit = 0;
  for (const q of query) {
    // «skull crusher» ↔ «skullcrusher»: злите слово теж рахується.
    if (candidate.some((c) => sameWord(q, c)) || (q.length >= 4 && joined.includes(q))) hit++;
  }
  return hit / query.length;
}

interface Indexed<T> {
  ex: T;
  exact: Set<string>;
  canon: Set<string>;
  fuzzyEn: string[];
  /** Токени англійських назв (для `coverage`), паралельно `fuzzyEn`. */
  tokensEn: string[][];
  /** Ядра (без обладнання) усіх назв і синонімів, відсортовані. */
  cores: Set<string>;
  fuzzyUk: string[];
}

/** Покажчик для багатьох назв одного плану (триграми рахуються ліниво). */
export function buildMatcher<T extends SearchableExercise>(exercises: readonly T[]) {
  const index: Indexed<T>[] = exercises.map((ex) => {
    const en = [ex.name, ...(ex.aliases ?? []).filter((a) => /[a-z]/i.test(a))];
    const uk = [ex.nameUk ?? "", ...(ex.aliases ?? []).filter((a) => /[а-яіїєґ]/i.test(a))].filter(
      Boolean,
    );
    const all = [ex.name, ex.nameUk ?? "", ...(ex.aliases ?? [])].filter(Boolean);
    const enTokens = en.map(nameTokens);
    return {
      ex,
      exact: new Set(all.map(normalizeText)),
      canon: new Set(all.map(canonical)),
      fuzzyEn: enTokens.map((t) => t.join(" ")),
      tokensEn: enTokens,
      cores: new Set(
        all.map((n) => coreTokens(nameTokens(n)).sort().join(" ")).filter((c) => c.length > 0),
      ),
      fuzzyUk: uk.map((n) => nameTokens(n).join(" ")),
    };
  });

  const candidate = (ex: T, confidence: number): MatchCandidate => ({
    key: ex.key,
    name: ex.name,
    nameUk: ex.nameUk ?? null,
    confidence: Math.round(confidence * 100) / 100,
  });

  return (name: string, nameUk?: string | null): NameMatch => {
    const n = normalizeText(name);
    const nUk = nameUk ? normalizeText(nameUk) : "";
    const result = (status: MatchStatus, candidates: MatchCandidate[]): NameMatch => ({
      name,
      nameUk: nameUk ?? null,
      status,
      best: status === "create" ? null : (candidates[0] ?? null),
      candidates,
    });

    const exact = index.find((x) => x.exact.has(n));
    if (exact) return result("exact", [candidate(exact.ex, 1)]);

    const c = canonical(name);
    const canonHits = index.filter((x) => x.canon.has(c));
    if (canonHits.length === 1 && canonHits[0])
      return result("auto", [candidate(canonHits[0].ex, 0.95)]);

    const qTokens = nameTokens(name);
    const q = qTokens.join(" ");
    const qCoreTokens = coreTokens(qTokens);
    const qCore = [...qCoreTokens].sort().join(" ");
    const latin = !/[а-яіїєґ]/i.test(name);
    const qUk = nUk ? nameTokens(nameUk ?? "").join(" ") : "";
    const qEq = equipmentInName(name) ?? (nameUk ? equipmentInName(nameUk) : null);
    const scored: { x: Indexed<T>; s: number }[] = [];
    for (const x of index) {
      let s = 0;
      // Триграми × покриття слів руху: інша вправа з тим самим обладнанням не виграє.
      x.fuzzyEn.forEach((f, i) => {
        const cov = latin ? coverage(qCoreTokens, x.tokensEn[i] ?? []) : 1;
        s = Math.max(s, trigramSimilarity(q, f) * (0.6 + 0.4 * cov));
      });
      // Той самий рух і те саме обладнання, яке в бібліотеці не в назві
      // («DB Lateral Raises» → «Side Lateral Raise», синонім «lateral raise», гантелі).
      if (latin && qEq && qCore && x.ex.equipment === qEq && x.cores.has(qCore))
        s = Math.max(s, 0.92);
      // Українська назва моделі (exerciseUk) чи українська назва в полі exercise.
      const ukQueries = [qUk, /[а-яіїєґ]/i.test(name) ? q : ""].filter(Boolean);
      for (const uq of ukQueries)
        for (const f of x.fuzzyUk) s = Math.max(s, trigramSimilarity(uq, f) * 0.95);
      if (nUk && x.exact.has(nUk)) s = Math.max(s, 0.92);
      if (canonHits.includes(x)) s = Math.max(s, 0.9);
      if (qEq && x.ex.equipment && x.ex.equipment !== qEq) s *= 0.85;
      if (s > 0) scored.push({ x, s });
    }
    scored.sort((a, b) => b.s - a.s || a.x.ex.name.length - b.x.ex.name.length);
    const top = scored.slice(0, 3).map((t) => candidate(t.x.ex, t.s));
    const best = top[0];
    if (!best || best.confidence < CHOOSE_MATCH) return result("create", top.slice(0, 3));
    if (best.confidence >= AUTO_MATCH && (top[1]?.confidence ?? 0) < best.confidence)
      return result("auto", top);
    return result(
      "choose",
      top.filter((t) => t.confidence >= CHOOSE_MATCH),
    );
  };
}

/** Зіставити одну назву (для багатьох — `buildMatcher`). */
export function matchExerciseName<T extends SearchableExercise>(
  exercises: readonly T[],
  name: string,
  nameUk?: string | null,
): NameMatch {
  return buildMatcher(exercises)(name, nameUk);
}
