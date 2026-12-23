import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { BookError, detectFormat, parseBook } from "./index";
import { type PdfItem, pdfBlocks, pdfSections } from "./pdfText";

const options = { pageLabel: (a: number, b: number) => `Сторінки ${a}–${b}` };
const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

describe("EPUB", () => {
  const files = {
    mimetype: "application/epub+zip",
    "META-INF/container.xml":
      '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
    "OPS/book.opf": `<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <metadata><dc:title>Маяк</dc:title><dc:creator>А. Автор</dc:creator><dc:language>uk-UA</dc:language></metadata>
      <manifest>
        <item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>
        <item id="a" href="text/one%20file.xhtml" media-type="application/xhtml+xml"/>
        <item id="b" href="text/two.xhtml" media-type="application/xhtml+xml"/>
        <item id="i" href="img/p.png" properties="cover-image" media-type="image/png"/>
      </manifest>
      <spine><itemref idref="nav"/><itemref idref="a"/><itemref idref="b"/></spine></package>`,
    "OPS/nav.xhtml": `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>
      <li><a href="text/one%20file.xhtml">Перший</a><ol><li><a href="text/one%20file.xhtml#mid">Середина</a></li></ol></li></ol></nav></body></html>`,
    "OPS/text/one file.xhtml": `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title><style>p{}</style></head><body>
      <h1>Перший</h1><p>Слово  <b>жирне</b> і
      <i>ку</i><i>рсив</i>.<script>alert(1)</script></p><img src="../img/p.png" alt="Мапа"/>
      <h2 id="mid">Середина</h2><blockquote><p>Цитата</p></blockquote><ul><li>раз</li><li><p>два</p></li></ul></body></html>`,
    // Зіпсований XHTML (незакритий тег) — читається як HTML; поза змістом → продовження.
    "OPS/text/two.xhtml": "<html><body><p>Продовження<br>з рядка<p>Ще</body></html>",
    "OPS/img/p.png": "png",
  };

  it("cuts sections by the contents and keeps text formatting", async () => {
    const book = await parseBook("x.epub", zip(files), options);
    expect(book).toMatchObject({ title: "Маяк", author: "А. Автор", lang: "uk", format: "epub" });
    expect(book.sections.map((s) => [s.title, s.level])).toEqual([
      ["Перший", 1],
      ["Середина", 2],
    ]);
    expect(book.sections[0]?.blocks).toEqual([
      { t: "h", x: "Перший", l: 1 },
      {
        t: "p",
        x: "Слово жирне і курсив.",
        m: [
          { s: 6, e: 11, k: "b" },
          { s: 14, e: 20, k: "i" },
        ],
      },
      { t: "img", src: "OPS/img/p.png", x: "Мапа" },
    ]);
    expect(book.sections[1]?.blocks.map((b) => [b.t, b.x])).toEqual([
      ["h", "Середина"],
      ["quote", "Цитата"],
      ["li", "раз"],
      ["li", "два"],
      ["p", "Продовження\nз рядка"],
      ["p", "Ще"],
    ]);
    expect(book.images.get("OPS/img/p.png")?.type).toBe("image/png");
    expect(book.cover?.size).toBe(3);
  });

  it("reads EPUB 2 contents and refuses protected books", async () => {
    const two = {
      ...files,
      "OPS/book.opf": files["OPS/book.opf"].replace(
        /<item id="nav"[^>]*>/,
        '<item id="n" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
      ),
      "OPS/toc.ncx": `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap><navPoint><navLabel><text>Один</text></navLabel><content src="text/one%20file.xhtml"/>
        <navPoint><navLabel><text>Два</text></navLabel><content src="text/two.xhtml"/></navPoint></navPoint></navMap></ncx>`,
    };
    const book = await parseBook("x.epub", zip(two), options);
    expect(book.sections.map((s) => [s.title, s.level])).toEqual([
      ["Один", 1],
      ["Два", 2],
    ]);
    const locked = {
      ...files,
      "META-INF/encryption.xml": '<e><CipherReference URI="OPS/text/two.xhtml"/></e>',
    };
    await expect(parseBook("x.epub", zip(locked), options)).rejects.toMatchObject({
      reason: "drm",
    });
    await expect(parseBook("x.epub", strToU8("PK broken"), options)).rejects.toBeInstanceOf(
      BookError,
    );
  });
});

it("FB2: nested sections, poems, pictures and windows-1251", async () => {
  const xml = `<?xml version="1.0" encoding="windows-1251"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
  <description><title-info><author><first-name>Ім</first-name><last-name>Автор</last-name></author><book-title>Книга</book-title><lang>uk</lang></title-info></description>
  <body><section><title><p>Розділ 1</p></title><p>Текст <strong>тут</strong></p><section><title><p>Частина</p></title><poem><stanza><v>Рядок</v></stanza></poem><image l:href="#p.png"/></section></section></body>
  <binary id="p.png" content-type="image/png">AAAA</binary></FictionBook>`;
  // windows-1251: А–я = 0xC0–0xFF, і = 0xB3, І = 0xB2
  const bytes = Uint8Array.from(xml, (c) => {
    const n = c.charCodeAt(0);
    return n < 128 ? n : c === "і" ? 0xb3 : c === "І" ? 0xb2 : n - 0x410 + 0xc0;
  });
  const book = await parseBook("x.fb2", bytes, options);
  expect(book).toMatchObject({ title: "Книга", author: "Ім Автор", lang: "uk", format: "fb2" });
  expect(book.sections.map((s) => [s.title, s.level, s.blocks.map((b) => b.x)])).toEqual([
    ["Розділ 1", 1, ["Розділ 1", "Текст тут"]],
    ["Частина", 2, ["Частина", "Рядок", ""]],
  ]);
  expect(book.sections[1]?.blocks[1]?.t).toBe("quote");
  expect(book.images.size).toBe(1);
  expect((await parseBook("x.fb2.zip", zipSync({ "x.fb2": bytes }), options)).title).toBe("Книга");
});

it("DOCX: headings by style name, lists, tables, deleted text", async () => {
  const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const book = await parseBook(
    "Звіт.docx",
    zip({
      "[Content_Types].xml": "<Types/>",
      "word/styles.xml": `<w:styles ${w}><w:style w:styleId="1"><w:name w:val="heading 1"/></w:style></w:styles>`,
      "word/document.xml": `<w:document ${w}><w:body>
        <w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>Вступ</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:b/><w:i w:val="0"/></w:rPr><w:t xml:space="preserve">Жирний </w:t></w:r><w:del><w:r><w:t>ні</w:t></w:r></w:del><w:r><w:t>текст</w:t></w:r></w:p>
        <w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>пункт</w:t></w:r></w:p>
        <w:tbl><w:tr><w:tc><w:p><w:r><w:t>а</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>б</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      </w:body></w:document>`,
    }),
    options,
  );
  expect(book.title).toBe("Звіт");
  expect(book.sections).toEqual([
    {
      title: "Вступ",
      level: 1,
      blocks: [
        { t: "h", x: "Вступ", l: 1 },
        { t: "p", x: "Жирний текст", m: [{ s: 0, e: 7, k: "b" }] },
        { t: "li", x: "пункт" },
        { t: "p", x: "а | б" },
      ],
    },
  ]);
});

it("Markdown and plain text", async () => {
  const md = `---\ntag: x\n---\n# Книга\nТекст **жирний** і [посилання](http://x).\nдругий рядок snake_case_name\n\n## Далі\n> цитата\n\n- [ ] пункт\n1. другий\n\n\`\`\`js\na  = 1\n\`\`\`\n---`;
  const book = await parseBook("n.md", strToU8(md), options);
  expect(book.title).toBe("Книга");
  expect(book.sections.map((s) => s.title)).toEqual(["Книга", "Далі"]);
  expect(book.sections.flatMap((s) => s.blocks.map((b) => [b.t, b.x]))).toEqual([
    ["h", "Книга"],
    ["p", "Текст жирний і посилання. другий рядок snake_case_name"],
    ["h", "Далі"],
    ["quote", "цитата"],
    ["li", "пункт"],
    ["li", "другий"],
    ["code", "a  = 1"],
    ["hr", ""],
  ]);
  const txt =
    "Вступне слово\nдалі\n\nРозділ 1\n\nПерший абзац\nдалі.\n\nРозділ 2. Кінець\n\nТекст.";
  const plain = await parseBook("Моя_книга.txt", strToU8(txt), options);
  expect(plain.title).toBe("Моя книга");
  expect(plain.sections.map((s) => [s.title, s.blocks.length])).toEqual([
    ["Моя книга", 1],
    ["Розділ 1", 2],
    ["Розділ 2. Кінець", 2],
  ]);
  await expect(parseBook("x.txt", strToU8("  \n "), options)).rejects.toMatchObject({
    reason: "empty",
  });
});

describe("PDF text", () => {
  const line = (str: string, y: number, x = 50, size = 10): PdfItem => ({
    str,
    x,
    y,
    size,
    width: str.length * 5,
  });
  const long = "Довгий рядок тексту, що займає всю ширину сторінки";
  const page = (n: number, items: PdfItem[]) => ({
    width: 400,
    height: 600,
    items: [line("Назва книги", 590), ...items, line(String(n), 10)],
  });

  it("joins lines and hyphens, drops running titles, continues over a page break", () => {
    const pages = [
      page(1, [
        line("Великий заголовок", 560, 50, 18),
        line(long, 540),
        line(`${long.slice(0, -4)}пере-`, 528),
      ]),
      page(2, [line("нос слова.", 560), line(long, 548, 65), line("кінець.", 536)]),
      page(3, [line(long, 560), line("далі.", 548)]),
    ];
    const { blocks, pageStart } = pdfBlocks(pages);
    expect(blocks.map((b) => [b.t, b.x])).toEqual([
      ["h", "Великий заголовок"],
      ["p", `${long} ${long.slice(0, -4)}перенос слова.`],
      ["p", `${long} кінець.`],
      ["p", `${long} далі.`],
    ]);
    expect(pageStart).toEqual([0, 2, 3]);
    expect(
      pdfSections(
        pages,
        [
          { title: "А", page: 0, level: 1 },
          { title: "Б", page: 2, level: 1 },
        ],
        options.pageLabel,
      ).map((s) => [s.title, s.blocks.length]),
    ).toEqual([
      ["А", 3],
      ["Б", 1],
    ]);
    expect(pdfSections(pages, [], options.pageLabel).map((s) => s.title)).toEqual(["Сторінки 1–3"]);
  });

  it("reads a real PDF file", async () => {
    const text = (s: string, y: number) => `BT /F1 12 Tf 50 ${y} Td (${s}) Tj ET\n`;
    const content =
      text("The lighthouse keeper wrote a letter every single evening", 700) +
      text("and never sent it.", 686);
    const objects = [
      "<</Type/Catalog/Pages 2 0 R>>",
      "<</Type/Pages/Kids[3 0 R]/Count 1>>",
      "<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
      `<</Length ${content.length}>>stream\n${content}endstream`,
      "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ];
    let pdf = "%PDF-1.4\n";
    const at = objects.map((o, i) => {
      const start = pdf.length;
      pdf += `${i + 1} 0 obj${o}endobj\n`;
      return start;
    });
    const xref = pdf.length;
    pdf += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
    const book = await parseBook("a.pdf", strToU8(pdf), options);
    expect(book.sections[0]?.blocks).toEqual([
      { t: "p", x: "The lighthouse keeper wrote a letter every single evening and never sent it." },
    ]);
    expect(book.lang).toBe("en");
  });
});

it("detects the format by content", () => {
  expect(detectFormat("file", strToU8("%PDF-1.7"))).toBe("pdf");
  expect(detectFormat("file", strToU8("<?xml?><FictionBook>"))).toBe("fb2");
  expect(detectFormat("file", zip({ "word/document.xml": "" }))).toBe("docx");
  expect(detectFormat("file", zip({ mimetype: "application/epub+zip" }))).toBe("epub");
  expect(detectFormat("note.md", strToU8("# a"))).toBe("md");
});
