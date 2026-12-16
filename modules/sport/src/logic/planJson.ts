// Пошук JSON у відповіді ШІ й строгий парсер, який на помилці каже JSON-шлях і рядок.
// docs/sport/plan-template.md «Як застосунок читає відповідь», крок 1.

export type JsonBlockSource = "fence-json" | "fence" | "braces";

export interface JsonBlock {
  text: string;
  /** Зсув початку блоку у вхідному тексті. */
  offset: number;
  source: JsonBlockSource;
}

const FENCE_RE =
  /(^|\n)[ \t]*(```+|~~~+)[ \t]*([A-Za-z0-9_+-]*)[^\n]*\n([\s\S]*?)\n[ \t]*\2[ \t]*(?=\n|$)/dg;

/**
 * Перший блок коду з мовою `json` (або `jsonc`/`json5`), інакше перший блок без мови, що
 * починається з `{`, інакше перший збалансований `{ … }` у тексті (незакритий — до кінця тексту,
 * тоді парсер скаже, що відповідь обірвана).
 */
export function findJsonBlock(input: string): JsonBlock | null {
  const text = input.replace(/^\uFEFF/, "");
  let plain: JsonBlock | null = null;
  let unclosedJson: JsonBlock | null = null;
  for (const m of text.matchAll(FENCE_RE)) {
    const lang = (m[3] ?? "").toLowerCase();
    const body = m[4] ?? "";
    const block = { text: body, offset: m.indices?.[4]?.[0] ?? 0 };
    if (lang === "json" || lang === "jsonc" || lang === "json5") {
      return { ...block, source: "fence-json" };
    }
    if (!plain && lang === "" && body.trimStart().startsWith("{"))
      plain = { ...block, source: "fence" };
  }
  if (plain) return plain;
  // Незакритий ```json (відповідь обрізана): усе після позначки.
  const open = /```+[ \t]*json[^\n]*\n/i.exec(text);
  if (open) {
    const start = open.index + open[0].length;
    unclosedJson = { text: text.slice(start), offset: start, source: "fence-json" };
  }
  const braces = balancedObject(text);
  if (unclosedJson && (!braces || braces.offset >= unclosedJson.offset)) return unclosedJson;
  return braces;
}

function balancedObject(text: string): JsonBlock | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"' || c === "”") inString = false;
      continue;
    }
    if (c === '"' || c === "“") inString = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return { text: text.slice(start, i + 1), offset: start, source: "braces" };
    }
  }
  return { text: text.slice(start), offset: start, source: "braces" };
}

export type JsonSyntaxCode =
  | "unexpected_end"
  | "trailing_comma"
  | "unexpected_token"
  | "bad_string"
  | "bad_number"
  | "comment";

export class JsonSyntaxError extends Error {
  constructor(
    readonly code: JsonSyntaxCode,
    /** JSON-шлях місця помилки, напр. `days[0].exercises[2]` ("" — корінь). */
    readonly path: string,
    readonly line: number,
    readonly column: number,
    /** Що знайшли замість очікуваного (для повідомлення). */
    readonly found: string,
  ) {
    super(`${code} at ${path || "$"} (line ${line}, column ${column})`);
    this.name = "JsonSyntaxError";
  }
}

type PathPart = string | number;

/** Шлях у форматі `days[0].exercises[1].reps`. */
export function formatPath(path: readonly PathPart[]): string {
  let out = "";
  for (const p of path) {
    if (typeof p === "number") out += `[${p}]`;
    else if (/^[A-Za-z_$][\w$]*$/.test(p)) out += out ? `.${p}` : p;
    else out += `[${JSON.stringify(p)}]`;
  }
  return out;
}

/**
 * Строгий JSON (RFC 8259) з JSON-шляхом у помилці. Кінцеві коми, коментарі й одинарні лапки —
 * помилки: кінцева кома часто означає, що модель викинула елемент, тож не вгадуємо.
 */
export function parseJsonStrict(text: string): unknown {
  let i = 0;
  const path: PathPart[] = [];

  const fail = (code: JsonSyntaxCode, at = i): never => {
    let line = 1;
    let col = 1;
    for (let k = 0; k < at && k < text.length; k++) {
      if (text[k] === "\n") {
        line++;
        col = 1;
      } else col++;
    }
    const found = at >= text.length ? "" : (text.slice(at, at + 12).split("\n")[0] ?? "");
    throw new JsonSyntaxError(code, formatPath(path), line, col, found);
  };

  const ws = () => {
    while (i < text.length) {
      const c = text[i];
      if (c === " " || c === "\t" || c === "\n" || c === "\r") i++;
      else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) fail("comment");
      else break;
    }
  };

  const value = (): unknown => {
    ws();
    if (i >= text.length) fail("unexpected_end");
    const c = text[i];
    if (c === "{") return object();
    if (c === "[") return array();
    if (c === '"') return string();
    if (c === "-" || (c !== undefined && c >= "0" && c <= "9")) return number();
    for (const [word, v] of [
      ["true", true],
      ["false", false],
      ["null", null],
    ] as const) {
      if (text.startsWith(word, i)) {
        i += word.length;
        return v;
      }
    }
    return fail("unexpected_token");
  };

  const object = () => {
    i++;
    const out: Record<string, unknown> = {};
    ws();
    if (text[i] === "}") {
      i++;
      return out;
    }
    for (;;) {
      ws();
      if (i >= text.length) fail("unexpected_end");
      if (text[i] !== '"') fail(text[i] === "}" ? "trailing_comma" : "unexpected_token");
      const key = string();
      ws();
      if (i >= text.length) fail("unexpected_end");
      if (text[i] !== ":") fail("unexpected_token");
      i++;
      path.push(key);
      const v = value();
      path.pop();
      Object.defineProperty(out, key, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      ws();
      if (i >= text.length) fail("unexpected_end");
      if (text[i] === ",") {
        i++;
        continue;
      }
      if (text[i] === "}") {
        i++;
        return out;
      }
      path.push(key);
      fail("unexpected_token");
    }
  };

  const array = () => {
    i++;
    const out: unknown[] = [];
    ws();
    if (text[i] === "]") {
      i++;
      return out;
    }
    for (;;) {
      ws();
      if (text[i] === "]") {
        path.push(out.length);
        fail("trailing_comma");
      }
      path.push(out.length);
      out.push(value());
      path.pop();
      ws();
      if (i >= text.length) fail("unexpected_end");
      if (text[i] === ",") {
        i++;
        continue;
      }
      if (text[i] === "]") {
        i++;
        return out;
      }
      path.push(out.length - 1);
      fail("unexpected_token");
    }
  };

  const string = (): string => {
    const start = i;
    i++;
    let out = "";
    while (i < text.length) {
      const c = text[i] as string;
      if (c === '"') {
        i++;
        return out;
      }
      if (c === "\n") fail("bad_string", start);
      if (c === "\\") {
        const e = text[i + 1];
        const map: Record<string, string> = {
          '"': '"',
          "\\": "\\",
          "/": "/",
          b: "\b",
          f: "\f",
          n: "\n",
          r: "\r",
          t: "\t",
        };
        if (e === "u" && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) {
          out += String.fromCharCode(Number.parseInt(text.slice(i + 2, i + 6), 16));
          i += 6;
          continue;
        }
        if (e === undefined || !(e in map)) fail("bad_string", i);
        out += map[e as string];
        i += 2;
        continue;
      }
      out += c;
      i++;
    }
    return fail("unexpected_end");
  };

  const number = (): number => {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) return fail("bad_number");
    i += m[0].length;
    return Number(m[0]);
  };

  const v = value();
  ws();
  if (i < text.length) fail("unexpected_token");
  return v;
}
