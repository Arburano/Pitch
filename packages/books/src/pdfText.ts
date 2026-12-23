import type { Block, BookSection } from "@study/core";

/** Рядок тексту сторінки, зібраний із шматків PDF. */
export interface PdfItem {
  str: string;
  x: number;
  /** Від низу сторінки, як у PDF. */
  y: number;
  width: number;
  /** Висота шрифту. */
  size: number;
}
export interface PdfPage {
  width: number;
  height: number;
  items: PdfItem[];
}
interface Line {
  text: string;
  x: number;
  right: number;
  y: number;
  size: number;
}

/** Скласти шматки в рядки в тому порядку, в якому їх віддає PDF (він тримає колонки окремо). */
export function pageLines(page: PdfPage): Line[] {
  const lines: Line[] = [];
  for (const item of page.items) {
    if (!item.str) continue;
    const last = lines.at(-1);
    const same = last && Math.abs(last.y - item.y) < Math.max(2, last.size * 0.4);
    if (same && item.x >= last.x) {
      const gap = item.x - last.right;
      const space = gap > item.size * 0.15 && !/\s$/.test(last.text) && !/^\s/.test(item.str);
      last.text += (space ? " " : "") + item.str;
      last.right = Math.max(last.right, item.x + item.width);
      last.size = Math.max(last.size, item.size);
    } else if (item.str.trim())
      lines.push({
        text: item.str,
        x: item.x,
        right: item.x + item.width,
        y: item.y,
        size: item.size,
      });
  }
  return lines
    .map((l) => ({ ...l, text: l.text.replace(/\s+/g, " ").trim() }))
    .filter((l) => l.text);
}

const median = (list: number[]): number =>
  [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
const foldNumber = (s: string) => s.replace(/\d+/g, "#").toLowerCase();

/** Колонтитули: той самий рядок (з іншим номером) угорі чи внизу багатьох сторінок. */
function runningTitles(pages: Line[][]): Set<string> {
  const seen = new Map<string, number>();
  for (const lines of pages)
    for (const l of new Set(
      [...lines.slice(0, 2), ...lines.slice(-2)].map((x) => foldNumber(x.text)),
    ))
      seen.set(l, (seen.get(l) ?? 0) + 1);
  const limit = Math.max(3, pages.length * 0.25);
  return new Set([...seen].filter(([, n]) => n >= limit).map(([text]) => text));
}

/**
 * Сторінки PDF → абзаци. Абзац закінчується коротким рядком, більшим відступом між рядками або
 * новим рядком з відступом; слово, розірване переносом, зшивається.
 */
export function pdfBlocks(pages: readonly PdfPage[]): { blocks: Block[]; pageStart: number[] } {
  const all = pages.map(pageLines);
  const repeated = runningTitles(all);
  const body = median(all.flatMap((ls) => ls.map((l) => Math.round(l.size * 2) / 2)));
  const blocks: Block[] = [];
  const pageStart: number[] = [];
  let open: { text: string; heading: boolean } | null = null;
  /** Останній рядок не дійшов до правого краю — абзац, мабуть, закінчився. */
  let lastShort = false;
  const flush = () => {
    if (!open) return;
    const x = open.text.trim();
    if (x) blocks.push(open.heading ? { t: "h", x, l: 2 } : { t: "p", x });
    open = null;
  };
  for (const page of all) {
    const lines = page.filter(
      (l, i) =>
        !(
          (i < 2 || i >= page.length - 2) &&
          (repeated.has(foldNumber(l.text)) || /^\d{1,4}$/.test(l.text))
        ),
    );
    const left = median(lines.map((l) => Math.round(l.x)));
    const right = Math.max(0, ...lines.map((l) => l.right));
    const step = median(
      lines
        .slice(1)
        .map((l, i) => Math.abs((lines[i] as Line).y - l.y))
        .filter((d) => d > 0),
    );
    pageStart.push(blocks.length + (open ? 1 : 0));
    lines.forEach((line, i) => {
      const prev = lines[i - 1];
      const heading = line.size > body * 1.2 && line.text.length < 160;
      const current = open as { text: string; heading: boolean } | null;
      const gap = prev ? prev.y - line.y : step;
      const indent = line.x - left > body * 0.8 && line.x - left < body * 6;
      const ended = current ? /[.!?:…»"”)]$/.test(current.text) : false;
      const fresh =
        !current ||
        heading !== current.heading ||
        gap > step * 1.45 ||
        gap < -step ||
        (prev !== undefined && !heading && indent && prev.x - left < body * 0.8) ||
        (ended && lastShort) ||
        /^[•▪–—-]\s/.test(line.text);
      // Нова сторінка чи колонка посеред речення не розриває абзац.
      const short = right - line.right > (right - left) * 0.12;
      const flows = current && !current.heading && !heading && !ended && (!prev || gap < -step);
      lastShort = short;
      if (fresh && !flows) {
        flush();
        open = { text: line.text, heading };
        return;
      }
      if (!current) return;
      if (/\p{L}[-‐\u00ad]$/u.test(current.text) && /^\p{Ll}/u.test(line.text))
        current.text = current.text.slice(0, -1) + line.text;
      else current.text += ` ${line.text}`;
    });
  }
  flush();
  return { blocks, pageStart };
}

const PAGES_PER_SECTION = 10;

/** Розділи PDF: за змістом файла, а коли його немає — за заголовками або по 10 сторінок. */
export function pdfSections(
  pages: readonly PdfPage[],
  outline: readonly { title: string; page: number; level: number }[],
  pageLabel: (from: number, to: number) => string,
): BookSection[] {
  const { blocks, pageStart } = pdfBlocks(pages);
  const cut = (starts: { title: string; level: number; at: number }[]): BookSection[] =>
    starts
      .map((s, i) => ({
        title: s.title,
        level: s.level,
        blocks: blocks.slice(i === 0 ? 0 : s.at, starts[i + 1]?.at),
      }))
      .filter((s) => s.blocks.length > 0);
  if (outline.length > 1) {
    const starts = outline.map((o) => {
      const from = pageStart[o.page] ?? 0;
      const to = pageStart[o.page + 1] ?? blocks.length;
      // Розділ часто починається посеред сторінки — шукаємо там його заголовок.
      const key = o.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
      const inside = blocks.slice(from, to + 1).findIndex(
        (b) =>
          b.x.length < 200 &&
          b.x
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, "")
            .includes(key),
      );
      return { title: o.title, level: o.level, at: from + Math.max(0, inside) };
    });
    return cut(
      starts
        .sort((a, b) => a.at - b.at)
        .filter((s, i, list) => i === list.length - 1 || s.at !== list[i + 1]?.at),
    );
  }
  const headings = blocks.flatMap((b, at) => (b.t === "h" ? [{ title: b.x, level: 1, at }] : []));
  if (headings.length >= 3 && headings.length <= pages.length) return cut(headings);
  const starts = [];
  for (let p = 0; p < pages.length; p += PAGES_PER_SECTION)
    starts.push({
      title: pageLabel(p + 1, Math.min(pages.length, p + PAGES_PER_SECTION)),
      level: 1,
      at: pageStart[p] ?? 0,
    });
  return cut(starts);
}
