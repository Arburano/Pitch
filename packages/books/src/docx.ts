import type { Block, SpanKind } from "@study/core";
import { sectionsByHeadings, TextBuilder } from "./blocks";
import type { ParsedBook } from "./types";
import { all, BookError, blobOf, mimeOf, parseXml, textOf, Zip } from "./zip";

const child = (el: Element, name: string) => [...el.children].find((c) => c.localName === name);
const attr = (el: Element | undefined, name: string) =>
  el?.getAttribute(`w:${name}`) ?? el?.getAttributeNS(el.namespaceURI, name) ?? null;

/** Рівень заголовка кожного стилю: Word зберігає назву стилю англійською, хоч якою мовою інтерфейс. */
function headingStyles(zip: Zip): Map<string, number> {
  const text = zip.text("word/styles.xml");
  const levels = new Map<string, number>();
  if (!text) return levels;
  for (const style of all(parseXml(text), "style")) {
    const name = attr(child(style, "name"), "val")?.toLowerCase() ?? "";
    const m = /^heading (\d)$/.exec(name);
    const level = m ? Number(m[1]) : name === "title" ? 1 : 0;
    const id = attr(style, "styleId");
    if (id && level) levels.set(id, level);
  }
  return levels;
}

/** DOCX: абзаци, заголовки, списки, таблиці рядками, картинки. */
export function parseDocx(bytes: Uint8Array): ParsedBook {
  const zip = new Zip(bytes);
  const main = zip.text("word/document.xml");
  if (!main) throw new BookError("format", "no document.xml");
  const body = all(parseXml(main), "body")[0];
  if (!body) throw new BookError("format", "no body");
  const styles = headingStyles(zip);
  const rels = new Map<string, string>();
  const relsText = zip.text("word/_rels/document.xml.rels");
  if (relsText)
    for (const r of all(parseXml(relsText), "Relationship"))
      rels.set(r.getAttribute("Id") ?? "", r.getAttribute("Target") ?? "");

  const images = new Map<string, Blob>();
  const blocks: Block[] = [];
  const inline = (el: Element, out: TextBuilder, pictures: Block[]): void => {
    for (const c of el.children) {
      const name = c.localName;
      if (name === "r") {
        const props = child(c, "rPr");
        const on = (tag: string) => {
          const p = props && child(props, tag);
          return Boolean(p) && !["0", "false", "none"].includes(attr(p, "val") ?? "");
        };
        const kinds: SpanKind[] = [];
        if (on("b")) kinds.push("b");
        if (on("i")) kinds.push("i");
        if (attr(props && child(props, "vertAlign"), "val") === "superscript") kinds.push("sup");
        for (const part of c.children) {
          if (part.localName === "t") out.add(part.textContent ?? "", kinds);
          else if (part.localName === "tab") out.add(" ", kinds);
          else if (part.localName === "br" || part.localName === "cr") out.newline();
          else if (part.localName === "drawing" || part.localName === "pict") {
            const ref = all(part, "blip")[0] ?? all(part, "imagedata")[0];
            const id = ref?.getAttribute("r:embed") ?? ref?.getAttribute("r:id");
            const target = id && rels.get(id);
            const path = target ? `word/${target.replace(/^\/?(word\/)?/, "")}` : "";
            const data = path ? zip.bytes(path) : undefined;
            if (data && mimeOf(path).startsWith("image/")) {
              images.set(path, blobOf(data, mimeOf(path)));
              pictures.push({ t: "img", src: path, x: "" });
            }
          }
        }
      } else if (["hyperlink", "ins", "smartTag", "sdt", "sdtContent"].includes(name))
        inline(c, out, pictures); // видалене в режимі правок (`del`) пропускаємо
    }
  };
  const paragraph = (p: Element): { text: TextBuilder; pictures: Block[] } => {
    const text = new TextBuilder();
    const pictures: Block[] = [];
    inline(p, text, pictures);
    return { text, pictures };
  };
  const walk = (root: Element): void => {
    for (const el of root.children) {
      if (el.localName === "p") {
        const props = child(el, "pPr");
        const level = styles.get(attr(props && child(props, "pStyle"), "val") ?? "");
        const list = props && child(props, "numPr");
        const { text, pictures } = paragraph(el);
        const block = text.build(level ? "h" : list ? "li" : "p", level);
        if (block) blocks.push(level ? { t: "h", x: block.x, l: level } : block);
        blocks.push(...pictures);
      } else if (el.localName === "tbl") {
        for (const row of all(el, "tr")) {
          const x = [...row.children]
            .filter((c) => c.localName === "tc")
            .map((c) => textOf(c) ?? "")
            .join(" | ");
          if (x.replace(/[ |]/g, "")) blocks.push({ t: "p", x });
        }
      } else if (el.localName === "sdt" || el.localName === "sdtContent") walk(el);
    }
  };
  walk(body);

  const core = zip.text("docProps/core.xml");
  const meta = core ? parseXml(core) : null;
  return {
    title: (meta && textOf(all(meta, "title")[0])) ?? "",
    author: meta && textOf(all(meta, "creator")[0]),
    lang: null,
    format: "docx",
    sections: sectionsByHeadings(blocks, ""),
    images,
  };
}
