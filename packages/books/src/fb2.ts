import type { Block, BookSection } from "@study/core";
import { TextBuilder } from "./blocks";
import type { ParsedBook } from "./types";
import { all, blobOf, decodeText, parseXml, textOf, Zip } from "./zip";

const INLINE = { strong: "b", emphasis: "i", style: null, code: "code", sup: "sup" } as const;

/** FictionBook 2 (`.fb2` або `.fb2.zip`). */
export function parseFb2(bytes: Uint8Array): ParsedBook {
  let data = bytes;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = new Zip(bytes);
    data = zip.bytes(zip.names.find((n) => /\.fb2$/i.test(n)) ?? "") ?? new Uint8Array();
  }
  const doc = parseXml(decodeText(data));
  const info = all(doc, "title-info")[0];
  const author = info && all(info, "author")[0];
  const name = (tag: string) => author && textOf(all(author, tag)[0]);

  const images = new Map<string, Blob>();
  for (const b of all(doc, "binary")) {
    const id = b.getAttribute("id");
    const type = b.getAttribute("content-type") ?? "image/jpeg";
    if (!id || !type.startsWith("image/")) continue;
    try {
      const raw = atob((b.textContent ?? "").replace(/\s+/g, ""));
      images.set(
        id,
        blobOf(
          Uint8Array.from(raw, (c) => c.charCodeAt(0)),
          type,
        ),
      );
    } catch {
      // Зіпсована картинка не заважає читати текст.
    }
  }

  const sections: BookSection[] = [];
  const text = (el: Element, kind: "p" | "h" | "quote", level = 1): Block | null => {
    const out = new TextBuilder();
    const walk = (node: Node, kinds: ("b" | "i" | "code" | "sup")[]) => {
      if (node.nodeType === 3) out.add(node.nodeValue ?? "", kinds);
      if (node.nodeType !== 1) return;
      const k = INLINE[(node as Element).localName as keyof typeof INLINE];
      for (const c of node.childNodes) walk(c, k && kind !== "h" ? [...kinds, k] : kinds);
    };
    walk(el, []);
    return out.build(kind, level);
  };

  function section(el: Element, level: number, fallback: string): void {
    const heading = [...el.children].find((c) => c.localName === "title");
    const title = textOf(heading) ?? fallback;
    let blocks: Block[] = [];
    const flush = () => {
      if (blocks.length > 0) sections.push({ title, level, blocks });
      blocks = [];
    };
    const add = (b: Block | null) => b && blocks.push(b);
    const walk = (node: Element, quote: boolean): void => {
      for (const c of node.children) {
        const tag = c.localName;
        if (tag === "section") {
          flush();
          section(c, level + 1, title);
        } else if (tag === "title") for (const p of c.children) add(text(p, "h", level));
        else if (tag === "subtitle") add(text(c, "h", level + 1));
        else if (tag === "image") {
          const href =
            c.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? c.getAttribute("href");
          const id = href?.replace(/^#/, "");
          if (id && images.has(id))
            blocks.push({ t: "img", src: id, x: c.getAttribute("alt") ?? "" });
        } else if (tag === "empty-line") continue;
        else if (tag === "tr") {
          const row = [...c.children].map((cell) => textOf(cell) ?? "").join(" | ");
          if (row.trim()) blocks.push({ t: "p", x: row });
        } else if (tag === "p" || tag === "v" || tag === "text-author")
          add(text(c, quote ? "quote" : "p"));
        else walk(c, quote || tag === "epigraph" || tag === "cite" || tag === "poem");
      }
    };
    walk(el, false);
    flush();
  }
  const coverRef = info && all(info, "coverpage")[0]?.getElementsByTagNameNS("*", "image")[0];
  const coverId =
    coverRef?.getAttributeNS("http://www.w3.org/1999/xlink", "href") ??
    coverRef?.getAttribute("href");
  const title = info ? textOf(all(info, "book-title")[0]) : null;
  for (const body of all(doc, "body")) {
    const notes = body.getAttribute("name") === "notes";
    section(body, notes ? 1 : 0, title ?? "");
  }
  for (const s of sections) s.level = Math.max(1, s.level);
  return {
    title: title ?? "",
    author: [name("first-name"), name("last-name")].filter(Boolean).join(" ") || null,
    lang: (info && textOf(all(info, "lang")[0])?.slice(0, 2).toLowerCase()) ?? null,
    format: "fb2",
    sections,
    images,
    cover: images.get(coverId?.replace(/^#/, "") ?? "") ?? null,
  };
}
