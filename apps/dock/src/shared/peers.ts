import { type IndexRecord, KINDS, type Kind, kindOf } from "@study/search";

/** Запис, порахований на іншому пристрої (`remote` — якому). */
export type Shown = IndexRecord & { remote?: "phone" | "computer" };

/**
 * Той самий файл на двох пристроях: назва, розмір і час зміни з точністю до секунди (Syncthing і
 * копіювання його зберігають). Хеш усіх файлів рахувати задля цього задорого.
 */
export const fileKey = (f: { path: string; size: number; modified: number }) =>
  `${f.path.slice(f.path.search(/[^\\/]*$/))}|${f.size}|${Math.floor(f.modified / 1000)}`;

const base64 = (bytes: Uint8Array) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};
const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Записи для спільної теки; шлях додає нативна частина (відносний і без приватного). */
export async function exportEntries(records: readonly IndexRecord[]) {
  return Promise.all(
    records
      .filter((r) => r.vectors.length > 0 && !r.error)
      .map(async ({ path, vectors, thumb, ...rest }) => ({
        path,
        data: {
          ...rest,
          vectors: vectors.map((v) => base64(new Uint8Array(v.buffer, v.byteOffset, v.length))),
          ...(thumb
            ? {
                thumb: base64(new Uint8Array(await thumb.arrayBuffer())),
                thumbType: thumb.type,
              }
            : {}),
        },
      })),
  );
}

const str = (v: unknown): v is string => typeof v === "string";
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Файл іншого пристрою. Биті чи чужі за форматом рядки пропускаються. */
export function parsePeer(content: string): Shown[] {
  const [head, ...lines] = content.split("\n");
  let device: "phone" | "computer";
  try {
    const h = JSON.parse(head ?? "");
    if (h.v !== 1) return [];
    device = h.device === "phone" ? "phone" : "computer";
  } catch {
    return [];
  }
  return lines.flatMap((line) => {
    try {
      const r = JSON.parse(line);
      if (!str(r.path) || !str(r.model) || !num(r.size) || !num(r.modified)) return [];
      const kind: Kind = KINDS.includes(r.kind) ? r.kind : kindOf(r.path);
      const record: Shown = {
        remote: device,
        path: `@${device}/${r.path}`,
        kind,
        model: r.model,
        size: r.size,
        modified: r.modified,
        vectors: (r.vectors as string[]).map((v) => new Int8Array(bytes(v).buffer)),
        ...(Array.isArray(r.snippets) ? { snippets: r.snippets.filter(str) } : {}),
        ...(str(r.thumb) ? { thumb: new Blob([bytes(r.thumb)], { type: r.thumbType }) } : {}),
        ...(str(r.sha256) ? { sha256: r.sha256 } : {}),
        ...(str(r.phash) ? { phash: r.phash } : {}),
        ...(num(r.width) && num(r.height) ? { width: r.width, height: r.height } : {}),
        ...(num(r.taken) ? { taken: r.taken } : {}),
      };
      return [record];
    } catch {
      return [];
    }
  });
}

/**
 * Що взяти готовим, а що показати як чуже: `adopt` — свої ще не пораховані файли, пораховані деінде
 * тією самою моделлю; `remote` — файли, яких тут немає.
 */
export function mergePeers(
  files: readonly { path: string; size: number; modified: number }[],
  indexed: ReadonlyMap<string, IndexRecord>,
  peers: readonly Shown[],
  model: string,
): { adopt: IndexRecord[]; remote: Shown[] } {
  const theirs = new Map<string, Shown>();
  for (const p of peers) if (p.model === model) theirs.set(fileKey(p), p);
  const mine = new Set(files.map(fileKey));
  const adopt = files.flatMap((file) => {
    const known = indexed.get(file.path);
    if (known?.model === model && known.size === file.size && known.modified === file.modified)
      return [];
    const found = theirs.get(fileKey(file));
    if (!found) return [];
    const { remote: _, ...record } = found;
    return [{ ...record, ...file, kind: kindOf(file.path) }];
  });
  return { adopt, remote: [...theirs].flatMap(([key, p]) => (mine.has(key) ? [] : [p])) };
}
