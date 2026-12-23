import type { Block, Span, SpanKind } from "@study/core";

/** Збирає текст блока і формат його частин; пробіли згортаються, як у HTML. */
export class TextBuilder {
  private text = "";
  private spans: Span[] = [];
  constructor(private readonly pre = false) {}

  add(raw: string, kinds: readonly SpanKind[]): void {
    let s = raw.replace(/\u00ad/g, ""); // м'які переноси заважають пошуку й цитатам
    if (!this.pre) {
      s = s.replace(/[ \t\r\n\f]+/g, " ");
      if (/^ /.test(s) && (this.text === "" || /[ \n]$/.test(this.text))) s = s.slice(1);
    }
    if (!s) return;
    const start = this.text.length;
    this.text += s;
    for (const k of kinds) {
      const last = this.spans.findLast((x) => x.k === k);
      if (last && last.e === start) last.e = this.text.length;
      else this.spans.push({ s: start, e: this.text.length, k });
    }
  }

  newline(): void {
    this.text = `${this.text.replace(/ +$/, "")}\n`;
  }

  /** Готовий блок або null, якщо тексту немає. */
  build(kind: "p" | "li" | "quote" | "code" | "h", level = 1): Block | null {
    const x = this.text.replace(/\s+$/, "");
    if (!x.trim()) return null;
    const m = this.spans
      .map((r) => ({ ...r, e: Math.min(r.e, x.length) }))
      .filter((r) => r.e > r.s);
    const format = m.length > 0 ? { m } : {};
    return kind === "h" ? { t: "h", x, l: level, ...format } : { t: kind, x, ...format };
  }
}

const INLINE: Record<string, SpanKind> = {
  b: "b",
  strong: "b",
  i: "i",
  em: "i",
  emphasis: "i", // FB2
  cite: "i",
  code: "code",
  tt: "code",
  sup: "sup",
};
const SKIP = new Set([
  "script",
  "style",
  "head",
  "template",
  "noscript",
  "iframe",
  "object",
  "form",
]);
const BLOCK = new Set(
  "address article aside blockquote body center dd details div dl dt fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 header hr html li main nav ol p pre section summary table tbody td tfoot th thead tr ul".split(
    " ",
  ),
);

export interface HtmlOptions {
  /** Ключ картинки за її `src`; null — пропустити. */
  image?: (src: string) => string | null;
}
export interface HtmlBlocks {
  blocks: Block[];
  /** id елемента → номер блока, з якого він починається (для змісту з посиланнями на середину). */
  anchors: Map<string, number>;
}

/**
 * HTML книги → блоки звичайного тексту. Документ має бути з `DOMParser`: такий документ не
 * виконує скриптів і не тягне ресурси, а далі з нього береться лише текст.
 */
export function htmlToBlocks(root: Element, options: HtmlOptions = {}): HtmlBlocks {
  const blocks: Block[] = [];
  const anchors = new Map<string, number>();
  let text = new TextBuilder();
  let kind: "p" | "li" | "quote" | "code" | "h" = "p";
  let level = 1;
  const flush = () => {
    const block = text.build(kind, level);
    if (block) blocks.push(block);
    text = new TextBuilder(kind === "code");
  };

  const walk = (node: Node, kinds: readonly SpanKind[]): void => {
    if (node.nodeType === 3) {
      text.add(node.nodeValue ?? "", kinds);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const name = el.localName.toLowerCase();
    if (SKIP.has(name)) return;
    const id = el.getAttribute("id") ?? (name === "a" ? el.getAttribute("name") : null);
    if (id) anchors.set(id, blocks.length + (BLOCK.has(name) && text.build("p") ? 1 : 0));

    if (name === "br") {
      text.newline();
      return;
    }
    if (name === "img" || name === "image") {
      const src =
        el.getAttribute("src") ??
        el.getAttribute("href") ??
        el.getAttributeNS("http://www.w3.org/1999/xlink", "href") ??
        el.getAttribute("xlink:href");
      const key = src ? options.image?.(src) : null;
      if (key) {
        flush();
        blocks.push({ t: "img", src: key, x: el.getAttribute("alt")?.trim() ?? "" });
      }
      return;
    }
    if (name === "hr") {
      flush();
      blocks.push({ t: "hr", x: "" });
      return;
    }
    if (name === "tr") {
      flush();
      [...el.children].forEach((cell, i) => {
        if (i > 0) text.add(" | ", []);
        for (const child of cell.childNodes) walk(child, kinds);
      });
      flush();
      return;
    }
    if (!BLOCK.has(name)) {
      const k = INLINE[name];
      const next = k && !kinds.includes(k) ? [...kinds, k] : kinds;
      for (const child of el.childNodes) walk(child, next);
      return;
    }

    flush();
    const outer = { kind, level };
    const h = /^h([1-6])$/.exec(name);
    if (h) {
      kind = "h";
      level = Number(h[1]);
    } else if (name === "li" || name === "dd") kind = "li";
    else if (name === "blockquote") kind = "quote";
    else if (name === "pre") kind = "code";
    text = new TextBuilder(kind === "code");
    // У заголовку жирне — вже весь заголовок.
    for (const child of el.childNodes) walk(child, h ? kinds.filter((k) => k !== "b") : kinds);
    flush();
    kind = outer.kind;
    level = outer.level;
    text = new TextBuilder(kind === "code");
  };
  walk(root, []);
  flush();
  return { blocks, anchors };
}

/** Розділи за заголовками документа (DOCX, Markdown): кожен H1–H2 відкриває новий. */
export function sectionsByHeadings(blocks: readonly Block[], fallback: string) {
  const levels = blocks.flatMap((b) => (b.t === "h" ? [b.l] : []));
  const top = levels.length > 0 ? Math.min(...levels) : 1;
  const sections: { title: string; level: number; blocks: Block[] }[] = [];
  for (const block of blocks) {
    if (block.t === "h" && block.l <= top + 1)
      sections.push({ title: block.x.replace(/\s+/g, " "), level: block.l - top + 1, blocks: [] });
    else if (sections.length === 0) sections.push({ title: fallback, level: 1, blocks: [] });
    sections.at(-1)?.blocks.push(block);
  }
  return sections;
}
