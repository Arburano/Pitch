/** Розбір тіла markdown: блоки коду, `[[посилання]]`, заголовки, inline-теги. */

export interface WikiLink {
  /** Ціль без `.md`, як написано: `Title` або `folder/Title`. */
  target: string;
  heading: string | null;
  alias: string | null;
  embed: boolean;
  /** Розділювач alias записано як `\|` (посилання в таблиці Obsidian). */
  escapedPipe: boolean;
  /** Позиції `[[`…`]]` (разом з `!`) у тексті, що розбирався. */
  start: number;
  end: number;
}

export interface Heading {
  level: number;
  text: string;
  /** Номер рядка в тілі, з 0. */
  line: number;
}

/** Діапазони `[start, end)` коду: огороджені блоки ``` / ~~~ і `inline`. */
export function codeRanges(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let pos = 0;
  let fence: { marker: string; start: number } | null = null;
  for (const line of text.split("\n")) {
    const lineEnd = pos + line.length;
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (m?.[1] && m[1][0] === fence.marker[0] && m[1].length >= fence.marker.length) {
        out.push([fence.start, lineEnd]);
        fence = null;
      }
    } else if (m?.[1]) {
      fence = { marker: m[1], start: pos };
    } else {
      const inline = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g;
      for (let x = inline.exec(line); x; x = inline.exec(line)) {
        out.push([pos + x.index, pos + x.index + x[0].length]);
      }
    }
    pos = lineEnd + 1;
  }
  if (fence) out.push([fence.start, text.length]);
  return out;
}

function inRanges(i: number, ranges: Array<[number, number]>): boolean {
  for (const [s, e] of ranges) if (i >= s && i < e) return true;
  return false;
}

const LINK_RE = /(!?)\[\[([^\]\n]+?)\]\]/g;

export function parseLinkInner(
  inner: string,
): Pick<WikiLink, "target" | "heading" | "alias" | "escapedPipe"> {
  const bar = inner.indexOf("|");
  const escapedPipe = bar > 0 && inner[bar - 1] === "\\";
  const left = bar < 0 ? inner : inner.slice(0, escapedPipe ? bar - 1 : bar);
  const alias = bar < 0 ? null : inner.slice(bar + 1).trim() || null;
  const hash = left.indexOf("#");
  const target = (hash < 0 ? left : left.slice(0, hash)).trim().replace(/\.md$/i, "");
  const heading = hash < 0 ? null : left.slice(hash + 1).trim() || null;
  return { target, heading, alias, escapedPipe };
}

/** Усі `[[…]]` поза кодом. `[[#Heading]]` (посилання всередині нотатки) має `target: ""`. */
export function extractLinks(text: string, code = codeRanges(text)): WikiLink[] {
  const out: WikiLink[] = [];
  for (let m = LINK_RE.exec(text); m; m = LINK_RE.exec(text)) {
    if (inRanges(m.index, code)) continue;
    out.push({
      ...parseLinkInner(m[2] ?? ""),
      embed: m[1] === "!",
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  LINK_RE.lastIndex = 0;
  return out;
}

/** Текст посилання назад: `[[target#heading|alias]]`. */
export function formatLink(
  l: Pick<WikiLink, "target" | "heading" | "alias" | "embed"> & { escapedPipe?: boolean },
): string {
  const bar = l.escapedPipe ? "\\|" : "|";
  return `${l.embed ? "!" : ""}[[${l.target}${l.heading ? `#${l.heading}` : ""}${l.alias ? `${bar}${l.alias}` : ""}]]`;
}

export function extractHeadings(text: string, code = codeRanges(text)): Heading[] {
  const out: Heading[] = [];
  let pos = 0;
  text.split("\n").forEach((line, i) => {
    const m = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (m && !inRanges(pos, code)) {
      out.push({ level: (m[1] ?? "").length, text: (m[2] ?? "").trim(), line: i });
    }
    pos += line.length + 1;
  });
  return out;
}

/** Як в Obsidian: `#тег`, `#a/b`, `#a-b_c`; не лише цифри; не в коді; `#` заголовка — не тег. */
const TAG_RE = /(^|[\s(,;])#([\p{L}\p{N}_/-]+)/gu;

export function extractInlineTags(text: string, code = codeRanges(text)): string[] {
  const out = new Set<string>();
  for (let m = TAG_RE.exec(text); m; m = TAG_RE.exec(text)) {
    const tag = m[2] ?? "";
    const at = m.index + (m[1] ?? "").length;
    if (/^[\p{N}]+$/u.test(tag.replace(/[/_-]/g, "")) || inRanges(at, code)) continue;
    out.add(normalizeTag(tag));
  }
  TAG_RE.lastIndex = 0;
  return [...out].filter((t) => t !== "");
}

export function normalizeTag(tag: string): string {
  return tag
    .trim()
    .replace(/^#+/, "")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
}

/** Перший змістовний рядок тіла для прев'ю (без заголовків-маркерів і розмітки). */
export function previewOf(body: string, max = 160): string {
  for (const raw of body.split("\n")) {
    const line = raw
      .replace(/^ {0,3}(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")
      .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
      .replace(/!?\[\[([^\]]+)\]\]/g, "$1")
      .trim();
    if (line === "" || /^(`{3,}|~{3,}|---+|\|)/.test(line)) continue;
    return line.length > max ? `${line.slice(0, max - 1)}…` : line;
  }
  return "";
}
