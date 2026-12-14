/**
 * Строга підмножина YAML для front matter нотаток: пласкі ключі, значення — рядок, число,
 * булеве, null, дата (як рядок) або список рядків (`[a, b]` чи блок `- a`). Усе інше (вкладені
 * мапи, блокові рядки `|`) зберігається як сирі рядки без змін — Obsidian-файли не псуються.
 * Порядок ключів зберігається; незмінені значення пишуться назад байт у байт.
 */
export type FmValue = string | number | boolean | null | string[];

export interface FmEntry {
  key: string;
  /** `undefined` — значення не розібрано (лише `raw`). */
  value: FmValue | undefined;
  /** Оригінальні рядки запису (ключ + продовження); прибирається, коли значення змінено. */
  raw?: string[];
}

export interface ParsedNote {
  /** `null` — у файлі немає front matter. */
  frontMatter: FmEntry[] | null;
  body: string;
  /** Зсув тіла від початку файлу (для позицій посилань). */
  bodyOffset: number;
  /** Блок `---` є, але не розбирається строгим парсером: він лишається як є (не в `body`). */
  frontMatterInvalid: boolean;
  /** Закінчення рядків файлу (за блоком `---` або першим рядком тіла). */
  eol: "\n" | "\r\n";
  /** Файл починався з BOM — зберігається при записі. */
  bom: boolean;
}

export interface NoteFormat {
  eol: "\n" | "\r\n";
  bom: boolean;
}

const eolOf = (s: string): "\n" | "\r\n" => (/^[^\n]*\r\n/.test(s) ? "\r\n" : "\n");

const KEY_RE = /^([A-Za-z0-9_][A-Za-z0-9_ .-]*?)\s*:(?:\s+(.*)|\s*)$/;

export function parseNote(text: string): ParsedNote {
  const bom = text.startsWith("\uFEFF");
  const src = bom ? text.slice(1) : text;
  const shift = text.length - src.length;
  const eol = eolOf(src);
  const plain = {
    frontMatter: null,
    body: src,
    bodyOffset: shift,
    frontMatterInvalid: false,
    eol,
    bom,
  };
  const open = /^---[ \t]*\r?\n/.exec(src);
  if (!open) return plain;
  const rest = src.slice(open[0].length);
  const close = /(^|\r?\n)---[ \t]*(\r?\n|$)/.exec(rest);
  if (!close) return plain;
  const yaml = rest.slice(0, close.index);
  const entries = parseYaml(yaml);
  const end = open[0].length + close.index + close[0].length;
  return {
    frontMatter: entries,
    body: src.slice(end),
    bodyOffset: shift + end,
    frontMatterInvalid: entries === null,
    eol,
    bom,
  };
}

function parseYaml(yaml: string): FmEntry[] | null {
  const lines = yaml === "" ? [] : yaml.split(/\r?\n/);
  const out: FmEntry[] = [];
  for (const line of lines) {
    const m = KEY_RE.exec(line);
    if (m && !/^\s/.test(line)) {
      const key = (m[1] ?? "").trim();
      const v = m[2];
      out.push({
        key,
        value: v === undefined || v.trim() === "" ? null : scalarOrFlow(v),
        raw: [line],
      });
      continue;
    }
    const last = out[out.length - 1];
    if (/^\s*(#.*)?$/.test(line)) {
      // Порожній рядок або коментар — приклеюємо до попереднього ключа, щоб не загубити.
      if (last) last.raw?.push(line);
      else out.push({ key: "", value: undefined, raw: [line] });
      continue;
    }
    if (!last || (!/^\s/.test(line) && !line.startsWith("-"))) return null;
    last.raw?.push(line);
    const item = /^\s*-\s+(.*)$|^\s*-\s*$/.exec(line);
    if (item && (last.value === null || Array.isArray(last.value))) {
      const list = Array.isArray(last.value) ? last.value : [];
      const s = item[1] === undefined ? "" : scalar(item[1]);
      list.push(s === null ? "" : String(s));
      last.value = list;
    } else {
      last.value = undefined; // складна структура: лише сирі рядки
    }
  }
  return out;
}

function stripComment(v: string): string {
  if (/^["']/.test(v)) return v;
  const i = v.search(/\s#/);
  return (i < 0 ? v : v.slice(0, i)).trim();
}

function scalarOrFlow(raw: string): FmValue | undefined {
  const v = stripComment(raw.trim());
  if (v.startsWith("[")) {
    if (!v.endsWith("]")) return undefined;
    const inner = v.slice(1, -1).trim();
    if (inner === "") return [];
    const items: string[] = [];
    for (const part of splitFlow(inner)) {
      const s = scalar(part.trim());
      items.push(s === null ? "" : String(s));
    }
    return items;
  }
  if (v.startsWith("{") || v.startsWith("|") || v.startsWith(">") || v.startsWith("&")) {
    return undefined;
  }
  return scalar(v);
}

function splitFlow(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (const ch of s) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function scalar(raw: string): string | number | boolean | null {
  const v = stripComment(raw.trim());
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    return v
      .slice(1, -1)
      .replace(/\\(["\\nt])/g, (_, c: string) => (c === "n" ? "\n" : c === "t" ? "\t" : c));
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'"))
    return v.slice(1, -1).replace(/''/g, "'");
  if (v === "" || v === "~" || v === "null") return null;
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(v) && !/^-?0\d/.test(v)) return Number(v);
  return v;
}

function needsQuotes(s: string): boolean {
  return (
    s === "" ||
    s !== s.trim() ||
    /^[-?:,[\]{}#&*!|>'"%@`]/.test(s) ||
    /:\s|\s#|:$/.test(s) ||
    /[\n\t]/.test(s) ||
    /^(true|false|null|~|yes|no|on|off)$/i.test(s) ||
    /^-?\d+(\.\d+)?$/.test(s)
  );
}

function formatScalar(v: string | number | boolean | null): string {
  if (v === null) return "";
  if (typeof v !== "string") return String(v);
  if (!needsQuotes(v)) return v;
  return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`;
}

function formatEntry(e: FmEntry): string[] {
  if (e.raw && e.raw.length > 0) return e.raw;
  const v = e.value;
  if (Array.isArray(v)) {
    if (v.length === 0) return [`${e.key}: []`];
    return [`${e.key}:`, ...v.map((s) => `  - ${formatScalar(s)}`)];
  }
  const s = formatScalar(v ?? null);
  return [s === "" ? `${e.key}:` : `${e.key}: ${s}`];
}

export function serializeFrontMatter(entries: FmEntry[], eol: "\n" | "\r\n" = "\n"): string {
  const lines = entries.flatMap(formatEntry);
  return `---${eol}${lines.length > 0 ? `${lines.join(eol)}${eol}` : ""}---${eol}`;
}

/** Файл цілком: front matter (якщо є) + тіло. */
export function serializeNote(
  frontMatter: FmEntry[] | null,
  body: string,
  format: NoteFormat = { eol: "\n", bom: false },
): string {
  const head = frontMatter === null ? "" : serializeFrontMatter(frontMatter, format.eol);
  return (format.bom ? "\uFEFF" : "") + head + body;
}

export function fmGet(entries: FmEntry[] | null, key: string): FmValue | undefined {
  return entries?.find((e) => e.key === key)?.value;
}

/** Новий список записів зі зміненим ключем (у тому ж місці) або доданим у кінець. */
export function fmSet(entries: FmEntry[], key: string, value: FmValue): FmEntry[] {
  let found = false;
  const out = entries.map((e) => {
    if (e.key !== key) return e;
    found = true;
    // Порожні рядки/коментарі після значення зберігаємо.
    const trailing = (e.raw ?? []).slice(1).filter((l) => /^\s*(#.*)?$/.test(l));
    return trailing.length > 0
      ? { key, value, raw: [...formatEntry({ key, value }), ...trailing] }
      : { key, value };
  });
  return found ? out : [...out, { key, value }];
}

export function fmDelete(entries: FmEntry[], key: string): FmEntry[] {
  return entries.filter((e) => e.key !== key);
}

/** Пласкі значення для API (`undefined` — складні структури, віддаються сирим текстом). */
export function fmToRecord(entries: FmEntry[] | null): Record<string, FmValue> {
  const out: Record<string, FmValue> = {};
  for (const e of entries ?? []) {
    if (e.key === "") continue;
    out[e.key] = e.value === undefined ? (e.raw ?? []).slice(1).join("\n") : e.value;
  }
  return out;
}
