/**
 * JSON Schema (як дає `z.toJSONSchema`, draft 2020-12) → підмножина OpenAPI, яку приймає Gemini
 * у `functionDeclarations[].parameters` і `responseSchema`: типи у верхньому регістрі, `nullable`
 * замість `null` у типах, лише дозволені ключі. Невідоме відкидається, а не ламає запит.
 */

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

const TYPES: Record<string, string> = {
  string: "STRING",
  number: "NUMBER",
  integer: "INTEGER",
  boolean: "BOOLEAN",
  array: "ARRAY",
  object: "OBJECT",
};

/** Числові обмеження, які Gemini приймає як є. */
const PASS_THROUGH = [
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "minProperties",
  "maxProperties",
] as const;

const STRING_FORMATS = new Set(["date-time", "enum"]);
const NUMBER_FORMATS = new Set(["float", "double", "int32", "int64"]);
const MAX_DEPTH = 12;

export function toGeminiSchema(schema: Json): Json {
  const defs = { ...(isObj(schema.$defs) ? schema.$defs : {}) };
  return convert(schema, defs, 0);
}

function resolveRef(ref: string, defs: Json): Json | null {
  const m = /^#\/\$defs\/(.+)$/.exec(ref);
  const target = m?.[1] ? defs[m[1]] : undefined;
  return isObj(target) ? target : null;
}

function nullOnly(s: unknown): boolean {
  return isObj(s) && (s.type === "null" || (s.const === null && s.type === undefined));
}

function convert(input: Json, defs: Json, depth: number): Json {
  // Надто глибоко або цикл через $ref — довільний рядок замість падіння.
  if (depth > MAX_DEPTH) return { type: "STRING" };
  let s = input;
  if (typeof s.$ref === "string") {
    const target = resolveRef(s.$ref, defs);
    if (!target) return { type: "STRING" };
    const { $ref: _, ...rest } = s;
    s = { ...target, ...rest };
  }
  if (Array.isArray(s.allOf) && s.allOf.length > 0 && isObj(s.allOf[0])) {
    const { allOf, ...rest } = s;
    s = { ...(allOf[0] as Json), ...rest };
  }

  const out: Json = {};
  if (typeof s.description === "string" && s.description) out.description = s.description;
  if (typeof s.title === "string" && s.title) out.title = s.title;

  // anyOf / oneOf: варіант `null` → nullable; один варіант лишається — розгортаємо.
  const union = Array.isArray(s.anyOf) ? s.anyOf : Array.isArray(s.oneOf) ? s.oneOf : null;
  if (union) {
    const variants = union.filter((v): v is Json => isObj(v) && !nullOnly(v));
    const nullable = union.some(nullOnly);
    if (variants.length === 1) {
      const inner = convert(variants[0] as Json, defs, depth + 1);
      return {
        ...inner,
        ...out,
        ...(nullable ? { nullable: true } : {}),
      };
    }
    return {
      ...out,
      anyOf: variants.map((v) => convert(v, defs, depth + 1)),
      ...(nullable ? { nullable: true } : {}),
    };
  }

  let type: string | undefined;
  let nullable = s.nullable === true;
  if (Array.isArray(s.type)) {
    const types = s.type.filter((t): t is string => typeof t === "string");
    nullable ||= types.includes("null");
    type = types.find((t) => t !== "null");
  } else if (typeof s.type === "string") type = s.type;

  // const / enum: Gemini знає enum лише для рядків.
  const values = "const" in s ? [s.const] : Array.isArray(s.enum) ? s.enum : null;
  if (values) {
    if (values.includes(null)) nullable = true;
    const rest = values.filter((v) => v !== null);
    if (rest.length > 0 && rest.every((v) => typeof v === "string")) {
      out.type = "STRING";
      out.enum = rest;
      out.format = "enum";
      if (nullable) out.nullable = true;
      return out;
    }
    if (!type && rest.length > 0) type = typeof rest[0] === "boolean" ? "boolean" : "number";
    const allowed = `one of ${rest.map((v) => JSON.stringify(v)).join(", ")}`;
    out.description = out.description ? `${out.description} (${allowed})` : allowed;
  }

  if (!type) {
    if (isObj(s.properties)) type = "object";
    else if (s.items !== undefined) type = "array";
    else type = "string";
  }
  out.type = TYPES[type] ?? "STRING";
  if (nullable) out.nullable = true;

  for (const key of PASS_THROUGH) {
    const v = s[key];
    // Межі безпечного цілого від `.int()` — шум для моделі.
    if (typeof v === "number" && Math.abs(v) < Number.MAX_SAFE_INTEGER) out[key] = v;
  }
  if (typeof s.format === "string") {
    if (
      (out.type === "STRING" && STRING_FORMATS.has(s.format)) ||
      ((out.type === "NUMBER" || out.type === "INTEGER") && NUMBER_FORMATS.has(s.format))
    ) {
      out.format = s.format;
    }
  }

  if (out.type === "OBJECT" && isObj(s.properties)) {
    const props: Json = {};
    for (const [name, value] of Object.entries(s.properties)) {
      if (isObj(value)) props[name] = convert(value, defs, depth + 1);
    }
    if (Object.keys(props).length > 0) out.properties = props;
    const required = Array.isArray(s.required)
      ? s.required.filter((r): r is string => typeof r === "string" && r in props)
      : [];
    if (required.length > 0) out.required = required;
  }
  if (out.type === "ARRAY") {
    out.items = isObj(s.items) ? convert(s.items, defs, depth + 1) : { type: "STRING" };
  }
  return out;
}

/**
 * Ім'я інструмента для Gemini: літера або `_` на початку, далі `[A-Za-z0-9_]`, до 64 символів.
 * Крапки (`ws.task.add`) → `__`, дефіси → `_` — так само, як `toolDefinitions` у `@study/commands`.
 */
export function geminiToolName(name: string): string {
  const safe = name
    .replaceAll(".", "__")
    .replaceAll("-", "_")
    .replace(/[^A-Za-z0-9_]/g, "_");
  const head = /^[A-Za-z_]/.test(safe) ? safe : `_${safe}`;
  return head.slice(0, 64);
}

export const GEMINI_TOOL_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
