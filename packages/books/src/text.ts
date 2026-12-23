import type { Block, BookSection, SpanKind } from "@study/core";
import { sectionsByHeadings, TextBuilder } from "./blocks";
import type { ParsedBook } from "./types";
import { decodeText } from "./zip";

/** **жирне**, *курсив*, `код`, [посилання](…) → текст. */
function inline(source: string, out: TextBuilder, kinds: readonly SpanKind[] = []): void {
  const TOKEN =
    /`([^`]+)`|!?\[([^\]]*)\]\([^)]*\)|\*\*(.+?)\*\*|__(.+?)__|(?<![\p{L}\p{N}*])\*([^*]+)\*|(?<![\p{L}\p{N}_])_([^_]+)_(?![\p{L}\p{N}_])/gu;
  let at = 0;
  for (const m of source.matchAll(TOKEN)) {
    out.add(source.slice(at, m.index), kinds);
    at = m.index + m[0].length;
    if (m[1] !== undefined) out.add(m[1], [...kinds, "code"]);
    else if (m[2] !== undefined) inline(m[2], out, kinds);
    else if (m[3] ?? m[4]) inline((m[3] ?? m[4]) as string, out, [...kinds, "b"]);
    else inline((m[5] ?? m[6]) as string, out, [...kinds, "i"]);
  }
  out.add(source.slice(at).replace(/\\([*_`[\]#])/g, "$1"), kinds);
}

export function markdownBlocks(source: string): Block[] {
  const lines = source.replace(/^\ufeff/, "").split(/\r?\n/);
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) lines.splice(0, end + 1); // YAML front matter
  }
  const blocks: Block[] = [];
  let buffer: string[] = [];
  let kind: "p" | "li" | "quote" = "p";
  const flush = () => {
    const out = new TextBuilder();
    inline(buffer.join("\n"), out);
    const block = out.build(kind);
    if (block) blocks.push(block);
    buffer = [];
    kind = "p";
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !lines[i]?.trim().startsWith(fence[1] as string))
        code.push(lines[i] as string);
      if (code.join("").trim()) blocks.push({ t: "code", x: code.join("\n") });
      continue;
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (heading) {
      flush();
      const out = new TextBuilder();
      inline(heading[2] as string, out);
      const block = out.build("h", heading[1]?.length);
      if (block) blocks.push(block);
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      blocks.push({ t: "hr", x: "" });
    } else if (item) {
      flush();
      kind = "li";
      buffer.push((item[1] as string).replace(/^\[[ x]\]\s+/i, ""));
    } else if (quote) {
      if (kind !== "quote") flush();
      kind = "quote";
      if (quote[1]) buffer.push(quote[1]);
      else {
        flush();
        kind = "quote";
      }
    } else if (line.trim() === "") flush();
    else buffer.push(line.trim());
  }
  flush();
  return blocks;
}

export function parseMarkdown(bytes: Uint8Array): ParsedBook {
  const blocks = markdownBlocks(decodeText(bytes));
  const first = blocks[0];
  return {
    title: first?.t === "h" ? first.x : "",
    author: null,
    lang: null,
    format: "md",
    sections: sectionsByHeadings(blocks, ""),
    images: new Map(),
  };
}

const CHAPTER =
  /^(?:(?:розділ|глава|частина|часть|chapter|part|kapitel)\s+[\p{L}\p{N}]+|пролог|епілог|эпилог|prologue|epilogue|вступ|передмова|післямова)(?:[.:\s–—-].{0,80})?$/iu;

/** Звичайний текст: абзаци через порожній рядок, а якщо їх немає — кожен рядок. */
export function parsePlain(bytes: Uint8Array): ParsedBook {
  const text = decodeText(bytes)
    .replace(/^\ufeff/, "")
    .replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const blank = lines.filter((l) => l.trim() === "").length;
  // Рядки, розірвані на фіксованій ширині (Project Gutenberg), треба знову зшити.
  const paragraphs =
    blank > lines.length / 25
      ? text.split(/\n\s*\n+/).map((p) => p.replace(/\s*\n\s*/g, " ").trim())
      : lines.map((l) => l.trim());
  const sections: BookSection[] = [];
  for (const x of paragraphs) {
    if (!x) continue;
    if (CHAPTER.test(x)) sections.push({ title: x, level: 1, blocks: [{ t: "h", x, l: 1 }] });
    else {
      if (sections.length === 0) sections.push({ title: "", level: 1, blocks: [] });
      sections.at(-1)?.blocks.push({ t: "p", x });
    }
  }
  return { title: "", author: null, lang: null, format: "txt", sections, images: new Map() };
}
