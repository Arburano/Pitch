// Безпечні автовиправлення плану від ШІ до перевірки схемою (docs/sport/plan-template.md,
// «Як застосунок читає відповідь», крок 2). Кожне виправлення не змінює змісту плану, лише
// форму: рядок-число → число, "8-10" → { min, max }, RPE → RIR, номери тижнів і порядок.
// Усе інше — помилка з JSON-шляхом. Вхід не змінюється.

import { formatPath } from "./planJson";

export type PlanFixCode =
  | "smart_quotes"
  | "number_string"
  | "range_string"
  | "rpe_to_rir"
  | "rir_round"
  | "week_number"
  | "weeks_generated"
  | "order_field"
  | "day_key"
  | "group_case";

export interface PlanFix {
  code: PlanFixCode;
  path: string;
  from?: unknown;
  to?: unknown;
}

type Obj = Record<string, unknown>;
type PathPart = string | number;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const NUM_RE = /^\s*(-?\d+(?:[.,]\d+)?)\s*$/;
const RANGE_RE = /^\s*(\d+(?:[.,]\d+)?)\s*(?:-|–|—|to|до)\s*(\d+(?:[.,]\d+)?)\s*$/i;
const ORDER_FIELDS = ["ord", "order", "index", "position"] as const;

const toNum = (s: string) => Number(s.replace(",", "."));

/** Нормалізує назву дня в ключ `[a-z0-9-]`; кирилиця й інше — прибирається. */
export function slugKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
}

class Fixer {
  readonly fixes: PlanFix[] = [];

  add(code: PlanFixCode, path: readonly PathPart[], from?: unknown, to?: unknown) {
    this.fixes.push({
      code,
      path: formatPath(path),
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
    });
  }

  /** Рядок-число → число. */
  num(o: Obj, key: string, path: readonly PathPart[]) {
    const v = o[key];
    if (typeof v !== "string") return;
    const m = NUM_RE.exec(v);
    if (!m?.[1]) return;
    const n = toNum(m[1]);
    o[key] = n;
    this.add("number_string", [...path, key], v, n);
  }

  /** Число, рядок-число, рядок-діапазон або `{ min, max }` з рядками всередині. */
  range(o: Obj, key: string, path: readonly PathPart[]) {
    const v = o[key];
    const p = [...path, key];
    if (typeof v === "string") {
      const r = RANGE_RE.exec(v);
      if (r?.[1] && r[2]) {
        const min = toNum(r[1]);
        const max = toNum(r[2]);
        const to = min === max ? min : { min, max };
        o[key] = to;
        this.add("range_string", p, v, to);
        return;
      }
      this.num(o, key, path);
      return;
    }
    if (isObj(v)) {
      const copy = { ...v };
      this.num(copy, "min", p);
      this.num(copy, "max", p);
      o[key] = copy;
    }
  }

  /** Прибирає поля порядку (`ord`, `order`…); якщо вони є в усіх — сортує за ними. */
  order(list: unknown[], path: readonly PathPart[]): unknown[] {
    const rows = list.map((v) => (isObj(v) ? { ...v } : v));
    let all = rows.length > 0;
    const keys: (number | null)[] = rows.map((r, idx) => {
      if (!isObj(r)) {
        all = false;
        return null;
      }
      let k: number | null = null;
      for (const f of ORDER_FIELDS) {
        if (!(f in r)) continue;
        const raw = r[f];
        const n = typeof raw === "number" ? raw : typeof raw === "string" ? toNum(raw) : Number.NaN;
        if (Number.isFinite(n) && k === null) k = n;
        delete r[f];
        this.add("order_field", [...path, idx, f], raw);
      }
      if (k === null) all = false;
      return k;
    });
    if (!all) return rows;
    return rows
      .map((r, idx) => ({ r, idx, k: keys[idx] as number }))
      .sort((a, b) => a.k - b.k || a.idx - b.idx)
      .map((x) => x.r);
  }
}

/** RPE → RIR: `RIR = 10 − RPE`, діапазон перевертається (RPE 7–8 → RIR 2–3), цілі числа. */
export function rpeToRir(rpe: unknown): unknown {
  const conv = (x: number) => Math.max(0, Math.round(10 - x));
  if (typeof rpe === "number") return conv(rpe);
  if (isObj(rpe) && typeof rpe.min === "number" && typeof rpe.max === "number") {
    const min = conv(rpe.max);
    const max = conv(rpe.min);
    return min === max ? min : { min, max };
  }
  return rpe;
}

function fixProgression(f: Fixer, o: Obj, key: string, path: readonly PathPart[]) {
  const p = o[key];
  if (!isObj(p)) return;
  const copy = { ...p };
  for (const k of ["increment", "failAfter", "deloadPercent"]) f.num(copy, k, [...path, key]);
  o[key] = copy;
}

function fixItem(f: Fixer, raw: unknown, path: readonly PathPart[]): unknown {
  if (!isObj(raw)) return raw;
  const it: Obj = { ...raw };
  for (const k of ["sets", "restSec", "warmupSets"]) f.num(it, k, path);
  for (const k of ["reps", "durationSec", "rir", "rpe"]) f.range(it, k, path);
  if (it.rpe !== undefined && it.rir === undefined) {
    const rir = rpeToRir(it.rpe);
    if (rir !== it.rpe) {
      f.add("rpe_to_rir", [...path, "rpe"], it.rpe, rir);
      delete it.rpe;
      it.rir = rir;
    }
  }
  const rir = it.rir;
  const round = (x: unknown) => (typeof x === "number" ? Math.round(x) : x);
  if (typeof rir === "number" && !Number.isInteger(rir)) {
    it.rir = Math.round(rir);
    f.add("rir_round", [...path, "rir"], rir, it.rir);
  } else if (
    isObj(rir) &&
    [rir.min, rir.max].some((x) => typeof x === "number" && !Number.isInteger(x))
  ) {
    const to = { min: round(rir.min), max: round(rir.max) };
    it.rir = to;
    f.add("rir_round", [...path, "rir"], rir, to);
  }
  if (typeof it.group === "string" && /^[a-z]$/.test(it.group)) {
    f.add("group_case", [...path, "group"], it.group, it.group.toUpperCase());
    it.group = it.group.toUpperCase();
  }
  if (isObj(it.load)) {
    const load = { ...it.load };
    f.num(load, "value", [...path, "load"]);
    it.load = load;
  }
  fixProgression(f, it, "progression", path);
  return it;
}

function fixDay(f: Fixer, raw: unknown, idx: number, taken: Set<string>): unknown {
  const path: PathPart[] = ["days", idx];
  if (!isObj(raw)) return raw;
  const d: Obj = { ...raw };
  f.num(d, "weekday", path);
  const key = d.key;
  const fromName = typeof d.name === "string" ? slugKey(d.name) : "";
  let next: string | null = null;
  if (key === undefined || key === "") next = fromName || `day-${idx + 1}`;
  else if (typeof key === "string" && !/^[a-z0-9-]{1,32}$/.test(key))
    next = slugKey(key) || fromName || `day-${idx + 1}`;
  if (next !== null) {
    let unique = next;
    for (let n = 2; taken.has(unique); n++) unique = `${next.slice(0, 29)}-${n}`;
    f.add("day_key", [...path, "key"], key, unique);
    d.key = unique;
  }
  if (typeof d.key === "string") taken.add(d.key);
  if (Array.isArray(d.exercises)) {
    d.exercises = f
      .order(d.exercises, [...path, "exercises"])
      .map((it, i) => fixItem(f, it, [...path, "exercises", i]));
  }
  return d;
}

export interface FixResult {
  value: unknown;
  fixes: PlanFix[];
}

/** Застосовує безпечні виправлення до розібраного JSON плану; вхід не змінюється. */
export function applyPlanFixes(input: unknown): FixResult {
  const f = new Fixer();
  if (!isObj(input)) return { value: input, fixes: [] };
  const plan: Obj = { ...input };
  for (const k of ["version", "lengthWeeks", "daysPerWeek"]) f.num(plan, k, []);
  fixProgression(f, plan, "progression", []);

  if (plan.weeks === undefined && typeof plan.lengthWeeks === "number") {
    const n = plan.lengthWeeks;
    if (Number.isInteger(n) && n >= 1 && n <= 16) {
      plan.weeks = Array.from({ length: n }, (_, i) => ({ week: i + 1 }));
      f.add("weeks_generated", ["weeks"], undefined, n);
    }
  } else if (Array.isArray(plan.weeks)) {
    plan.weeks = plan.weeks.map((w, i) => {
      if (!isObj(w)) return w;
      const copy: Obj = { ...w };
      for (const k of ["week", "setsFactor", "loadFactor", "rirDelta"])
        f.num(copy, k, ["weeks", i]);
      if (copy.week === undefined) {
        copy.week = i + 1;
        f.add("week_number", ["weeks", i, "week"], undefined, i + 1);
      }
      return copy;
    });
  }

  if (Array.isArray(plan.days)) {
    const days = f.order(plan.days, ["days"]);
    // Ключі, які лишаться без змін, зайняті; нові генеруються унікальними.
    const taken = new Set<string>();
    for (const d of days) {
      if (isObj(d) && typeof d.key === "string" && /^[a-z0-9-]{1,32}$/.test(d.key))
        taken.add(d.key);
    }
    plan.days = days.map((d, i) => fixDay(f, d, i, taken));
  }
  return { value: plan, fixes: f.fixes };
}
