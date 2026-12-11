const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
};

/** Іменовані (поширені) й числові HTML-сутності. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, e: string) => {
    let code: number;
    if (e.startsWith("#x") || e.startsWith("#X")) code = Number.parseInt(e.slice(2), 16);
    else if (e.startsWith("#")) code = Number.parseInt(e.slice(1), 10);
    else return ENTITIES[e] ?? whole;
    return Number.isNaN(code) || code > 0x10ffff ? whole : String.fromCodePoint(code);
  });
}

/** HTML-фрагмент → один рядок чистого тексту. */
export function plain(html: string | null | undefined): string {
  return decodeEntities((html ?? "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}
