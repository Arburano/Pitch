import type { Json } from "./item";

/**
 * Злиття конфліктних копій Syncthing (docs/data-model.md: `fields` — час останньої зміни кожного
 * змінюваного поля). Поле бере значення з тієї копії, де його змінили пізніше; стани кроків конвеєра
 * беруть «далі просунутий»; медіа — об'єднання за шляхом файлу.
 */

const STEP_RANK: Record<string, number> = {
  pending: 0,
  running: 1,
  waiting_quota: 1,
  waiting_pc: 1,
  failed: 2,
  needs_review: 2,
  skipped: 3,
  done: 3,
};

const obj = (v: unknown): Json =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {};

export function mergeByFields(main: Json, other: Json): Json {
  const out: Json = { ...main };
  const mainFields = obj(main.fields);
  const otherFields = obj(other.fields);
  const fields: Json = { ...mainFields };
  for (const [key, stamp] of Object.entries(otherFields)) {
    const mine = mainFields[key];
    if (typeof stamp === "string" && (typeof mine !== "string" || stamp > mine)) {
      out[key] = other[key];
      fields[key] = stamp;
    }
  }
  // Ключі, яких у main немає взагалі (нова версія схеми на іншому пристрої).
  for (const [key, value] of Object.entries(other)) if (!(key in out)) out[key] = value;
  out.fields = fields;
  return out;
}

export function mergeItem(main: Json, other: Json): Json {
  const out = mergeByFields(main, other);
  const status: Json = { ...obj(main.status) };
  for (const [step, state] of Object.entries(obj(other.status))) {
    const mine = status[step];
    if (typeof state === "string" && (STEP_RANK[state] ?? 0) > (STEP_RANK[String(mine)] ?? -1))
      status[step] = state;
  }
  out.status = status;
  const media = new Map<string, unknown>();
  for (const m of [
    ...(Array.isArray(main.media) ? main.media : []),
    ...(Array.isArray(other.media) ? other.media : []),
  ]) {
    const file = obj(m).file;
    if (typeof file === "string" && !media.has(file)) media.set(file, m);
  }
  if (media.size > 0) out.media = [...media.values()];
  const v = Math.max(Number(main.schemaVersion) || 0, Number(other.schemaVersion) || 0);
  if (v > 0) out.schemaVersion = v;
  return out;
}
