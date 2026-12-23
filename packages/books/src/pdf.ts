import { type PdfPage, pdfSections } from "./pdfText";
import type { ParsedBook } from "./types";
import { BookError } from "./zip";

/** PDF з текстом (скани без тексту — `BookError("empty")`). pdf.js вантажиться лише тут. */
export async function parsePdf(
  bytes: Uint8Array,
  options: {
    pageLabel: (from: number, to: number) => string;
    onProgress?: (fraction: number) => void;
  },
): Promise<ParsedBook> {
  // legacy-збірка: системний WebView на Android може бути старішим за браузер.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof Worker !== "undefined")
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
      import.meta.url,
    ).href;
  const task = pdfjs.getDocument({
    data: bytes,
    // Чужий файл: без звернень до мережі.
    disableAutoFetch: true,
    useSystemFonts: true,
  });
  try {
    const doc = await task.promise.catch((e: Error) => {
      throw new BookError(e.name === "PasswordException" ? "drm" : "format", e.message);
    });
    const pages: PdfPage[] = [];
    let letters = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const [, , width = 0, height = 0] = page.view;
      const content = await page.getTextContent();
      const items = content.items.flatMap((i) =>
        "str" in i
          ? [
              {
                str: i.str,
                x: i.transform[4] as number,
                y: i.transform[5] as number,
                width: i.width,
                size: Math.hypot(i.transform[2] as number, i.transform[3] as number) || i.height,
              },
            ]
          : [],
      );
      for (const i of items) letters += i.str.trim().length;
      pages.push({ width, height, items });
      page.cleanup();
      options.onProgress?.(n / doc.numPages);
    }
    if (letters < doc.numPages * 20) throw new BookError("empty");

    const outline: { title: string; page: number; level: number }[] = [];
    const walk = async (
      nodes: Awaited<ReturnType<typeof doc.getOutline>> | undefined,
      level: number,
    ): Promise<void> => {
      for (const node of nodes ?? []) {
        try {
          const dest =
            typeof node.dest === "string" ? await doc.getDestination(node.dest) : node.dest;
          const ref = dest?.[0];
          if (ref && node.title.trim())
            outline.push({
              title: node.title.replace(/\s+/g, " ").trim(),
              page: typeof ref === "number" ? ref : await doc.getPageIndex(ref),
              level,
            });
        } catch {
          // Зламане посилання змісту — пропускаємо сам пункт.
        }
        if (level < 2) await walk(node.items, level + 1);
      }
    };
    await walk((await doc.getOutline()) ?? undefined, 1);

    const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
    const meta = info as { Title?: unknown; Author?: unknown; Language?: unknown };
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    return {
      title: str(meta.Title) ?? "",
      author: str(meta.Author),
      lang: str(meta.Language)?.slice(0, 2).toLowerCase() ?? null,
      format: "pdf",
      sections: pdfSections(pages, outline, options.pageLabel),
      images: new Map(),
    };
  } finally {
    await task.destroy();
  }
}
