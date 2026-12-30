import { fuse, type IndexRecord, nearest } from "@study/search";

export interface Hit {
  record: IndexRecord;
  /** Індекс шматка, кадру чи відрізка звуку, що збігся. */
  at: number;
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Скільки слів запиту є в назві чи тексті (за початком слова, щоб ловити відмінки). */
function lexical(query: readonly string[], record: IndexRecord): number {
  const hay = `${record.path} ${record.snippets?.join(" ") ?? ""}`.toLowerCase();
  return query.filter((w) => hay.includes(w.length > 4 ? w.slice(0, -1) : w)).length;
}

/**
 * Один пошук по всіх файлах: за змістом (вектори) і за словами, злиті за місцями. Без вектора
 * запиту (модель недоступна) лишається пошук за словами.
 */
export function findFiles(
  records: readonly IndexRecord[],
  text: string,
  vector: Int8Array | null,
  limit = 60,
): Hit[] {
  const query = words(text).filter((w) => w.length > 2);
  const byWords = records
    .map((r) => ({ path: r.path, n: query.length ? lexical(query, r) : 0 }))
    .filter((x) => x.n > 0 && x.n >= Math.ceil(query.length / 2))
    .sort((a, b) => b.n - a.n || a.path.localeCompare(b.path))
    .map((x) => x.path);
  const usable = records.filter((r) => !r.error);
  const semantic = vector
    ? nearest(
        vector,
        usable.filter((r) => r.vectors.length > 0).map((r) => ({ id: r.path, vectors: r.vectors })),
        limit,
      )
    : [];
  const at = new Map(semantic.map((s) => [s.id, s.at ?? 0]));
  const byPath = new Map(records.map((r) => [r.path, r]));
  return fuse([semantic.map((s) => s.id), byWords], limit).flatMap(({ id }) => {
    const record = byPath.get(id);
    return record ? [{ record, at: at.get(id) ?? 0 }] : [];
  });
}

/** Кандидати для агента: з запасом, бо приватні файли відсіює нативна частина. */
export function agentHits(
  records: readonly IndexRecord[],
  query: { query: string; kinds: readonly string[]; limit: number },
  vector: Int8Array | null,
) {
  const pool = query.kinds.length ? records.filter((r) => query.kinds.includes(r.kind)) : records;
  return findFiles(pool, query.query, vector, query.limit * 5).map(({ record, at }) => {
    const snippet = record.snippets?.[at] ?? record.snippets?.[0];
    return {
      path: record.path,
      kind: record.kind,
      ...(snippet ? { snippet } : {}),
      ...(record.kind === "audio" && at > 0 ? { at: at * 10 } : {}),
    };
  });
}
