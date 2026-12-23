import type { Block, BookSection } from "@study/core";
import { htmlToBlocks } from "./blocks";
import type { ParsedBook } from "./types";
import {
  all,
  BookError,
  blobOf,
  decodeURIComponentSafe,
  mimeOf,
  parseMarkup,
  parseXml,
  textOf,
  Zip,
} from "./zip";

/** Шлях відносно файла всередині архіву: `../Images/a.png`. */
function resolve(base: string, href: string): string {
  const out = base.split("/").slice(0, -1);
  for (const part of decodeURIComponentSafe(href.split("#")[0] ?? "").split("/")) {
    if (part === "..") out.pop();
    else if (part !== "." && part !== "") out.push(part);
  }
  return out.join("/");
}

interface TocEntry {
  path: string;
  anchor: string | null;
  title: string;
  level: number;
}

function toc(zip: Zip, path: string): TocEntry[] {
  const text = zip.text(path);
  if (!text) return [];
  const doc = parseMarkup(text);
  const entry = (href: string | null, title: string | null, level: number): TocEntry[] =>
    href && title
      ? [{ path: resolve(path, href), anchor: href.split("#")[1] || null, title, level }]
      : [];
  const depth = (el: Element, tag: string) => {
    let n = 0;
    for (let p = el.parentElement; p; p = p.parentElement) if (p.localName === tag) n++;
    return n;
  };
  const points = all(doc, "navPoint"); // EPUB 2, toc.ncx
  if (points.length > 0)
    return points.flatMap((p) =>
      entry(
        all(p, "content")[0]?.getAttribute("src") ?? null,
        textOf(all(p, "text")[0]),
        depth(p, "navPoint") + 1,
      ),
    );
  const navs = all(doc, "nav");
  const nav =
    navs.find((n) =>
      (n.getAttribute("epub:type") ?? n.getAttribute("role") ?? "").includes("toc"),
    ) ?? navs[0];
  return nav
    ? all(nav, "a").flatMap((a) => entry(a.getAttribute("href"), textOf(a), depth(a, "ol")))
    : [];
}

export function parseEpub(bytes: Uint8Array): ParsedBook {
  const zip = new Zip(bytes);
  const container = zip.text("META-INF/container.xml");
  if (!container) throw new BookError("format", "no container.xml");
  const opfPath = all(parseXml(container), "rootfile")[0]?.getAttribute("full-path") ?? "";
  const opfText = zip.text(opfPath);
  if (!opfText) throw new BookError("format", "no package file");
  // Шифрування шрифтів — ще не DRM; зашифрований сам текст — уже так.
  const encryption = zip.text("META-INF/encryption.xml");
  if (encryption && /\.x?html?["']/i.test(encryption)) throw new BookError("drm");

  const opf = parseXml(opfText);
  const meta = (name: string) =>
    textOf(all(opf, name).find((e) => e.namespaceURI?.includes("purl.org/dc")));
  const manifest = new Map(
    all(opf, "item").map((i) => [
      i.getAttribute("id") ?? "",
      {
        path: resolve(opfPath, i.getAttribute("href") ?? ""),
        properties: i.getAttribute("properties") ?? "",
        type: i.getAttribute("media-type") ?? "",
      },
    ]),
  );
  const items = [...manifest.values()];
  const nav = items.find((i) => i.properties.split(" ").includes("nav"));
  const ncx = items.find((i) => i.type === "application/x-dtbncx+xml");
  let entries = nav ? toc(zip, nav.path) : [];
  if (entries.length === 0 && ncx) entries = toc(zip, ncx.path);

  const images = new Map<string, Blob>();
  const sections: BookSection[] = [];
  for (const ref of all(opf, "itemref")) {
    const item = manifest.get(ref.getAttribute("idref") ?? "");
    if (!item || item === nav) continue;
    const text = zip.text(item.path);
    if (!text) continue;
    const doc = parseMarkup(text);
    const body = all(doc, "body")[0] ?? doc.documentElement;
    const { blocks, anchors } = htmlToBlocks(body, {
      image: (src) => {
        const path = resolve(item.path, src);
        const data = zip.bytes(path);
        if (!data) return null;
        if (!images.has(path)) images.set(path, blobOf(data, mimeOf(path)));
        return path;
      },
    });
    if (blocks.length === 0) continue;

    // Один файл може містити кілька розділів змісту: ріжемо в тих місцях, куди веде зміст.
    const starts = entries
      .filter((e) => e.path === item.path)
      .map((e) => ({ ...e, at: e.anchor ? (anchors.get(e.anchor) ?? 0) : 0 }))
      .sort((a, b) => a.at - b.at)
      .filter((e, i, list) => i === 0 || e.at !== list[i - 1]?.at);
    const previous = sections.at(-1);
    const push = (title: string, level: number, part: Block[]) => {
      if (part.length > 0) sections.push({ title, level, blocks: part });
    };
    const first = starts[0];
    if (!first) {
      const heading = blocks.find((b) => b.t === "h");
      // Файл поза змістом без власного заголовка — продовження попереднього розділу.
      if (entries.length > 0 && previous && !heading) previous.blocks.push(...blocks);
      else push(heading?.x ?? previous?.title ?? meta("title") ?? "", 1, blocks);
      continue;
    }
    if (first.at > 0) {
      const before = blocks.slice(0, first.at);
      if (previous) previous.blocks.push(...before);
      else push(first.title, first.level, before);
    }
    starts.forEach((e, i) => {
      push(e.title, e.level, blocks.slice(e.at, starts[i + 1]?.at));
    });
  }
  const coverId = all(opf, "meta")
    .find((m) => m.getAttribute("name") === "cover")
    ?.getAttribute("content");
  const cover =
    items.find((i) => i.properties.split(" ").includes("cover-image")) ??
    (coverId ? manifest.get(coverId) : undefined);
  const coverData = cover?.type.startsWith("image/") ? zip.bytes(cover.path) : undefined;
  return {
    title: meta("title") ?? "",
    author: meta("creator"),
    lang: meta("language")?.slice(0, 2).toLowerCase() ?? null,
    format: "epub",
    sections,
    images,
    cover: cover && coverData ? blobOf(coverData, cover.type) : null,
  };
}
