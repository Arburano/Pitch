import { NotesError } from "./errors";

/**
 * Шляхи всередині сховища — відносні, з `/`, без `.`/`..`, без початкового `/` і літери диска.
 * Корінь сховища — `""`. Усе, що потрапляє у ФС, проходить через `normalizeRel` + `absPath`.
 */
export function normalizeRel(input: string, validate = true): string {
  if (input.includes("\0")) throw new NotesError("invalid", "Path contains NUL");
  const p = input.replace(/\\/g, "/").trim();
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p) || p.startsWith("~")) {
    throw new NotesError("invalid", `Absolute paths are not allowed: ${input}`);
  }
  const out: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") throw new NotesError("invalid", `Path escapes the vault: ${input}`);
    if (validate && !isValidSegment(seg)) {
      throw new NotesError(
        "invalid",
        `Path segment "${seg}" has characters invalid on Windows/Android`,
      );
    }
    out.push(seg);
  }
  return out.join("/");
}

/** Абсолютний шлях у ФС для відносного шляху сховища. */
export function absPath(root: string, rel: string): string {
  const r = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const n = normalizeRel(rel);
  return n === "" ? r || "/" : `${r}/${n}`;
}

export function parentOf(rel: string): string {
  const i = rel.lastIndexOf("/");
  return i < 0 ? "" : rel.slice(0, i);
}

export function nameOf(rel: string): string {
  const i = rel.lastIndexOf("/");
  return i < 0 ? rel : rel.slice(i + 1);
}

export function joinRel(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

/** Назва нотатки = ім'я файлу без `.md`. */
export function titleOf(rel: string): string {
  return nameOf(rel).replace(/\.md$/i, "");
}

export function isNoteFile(name: string): boolean {
  return /\.md$/i.test(name) && !name.startsWith(".");
}

/** Приховане (`.obsidian`, `.trash`, тимчасові файли) — не показується у списках і пошуку. */
export function isHiddenSegment(name: string): boolean {
  return name.startsWith(".");
}

/** Чи лежить `rel` у теці `folder` (рекурсивно). `""` — корінь, містить усе. */
export function isInside(rel: string, folder: string): boolean {
  return folder === "" || rel === folder || rel.startsWith(`${folder}/`);
}

const FORBIDDEN = /[\\/:*?"<>|]/g;
const FORBIDDEN_ONE = /[\\/:*?"<>|]/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what we strip
const CONTROL = /[\u0000-\u001f\u007f]/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what we reject
const CONTROL_ONE = /[\u0000-\u001f\u007f]/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
/** Межа для основи імені в байтах UTF-8: з ` 99` і `.md` — до 200 байтів (ФС дозволяють 255). */
export const MAX_NAME_BYTES = 190;

/** Сегмент шляху без символів, заборонених на Windows/Android (`:` — це ще й ADS на NTFS). */
export function isValidSegment(seg: string): boolean {
  return !FORBIDDEN_ONE.test(seg) && !CONTROL_ONE.test(seg);
}

const utf8Len = (s: string) => new TextEncoder().encode(s).length;

/** Обрізати до `maxBytes` байтів UTF-8 по межі кодових точок. */
export function truncateBytes(s: string, maxBytes: number): string {
  if (utf8Len(s) <= maxBytes) return s;
  let out = "";
  let bytes = 0;
  for (const cp of s) {
    const n = utf8Len(cp);
    if (bytes + n > maxBytes) break;
    out += cp;
    bytes += n;
  }
  return out;
}

/**
 * Безпечне ім'я файлу/теки для Windows і Android: без `\ / : * ? " < > |` і керівних символів,
 * пробіли згорнуті, без крапок/пробілів на краях, без зарезервованих імен Windows.
 */
export function sanitizeName(input: string, fallback = "Untitled"): string {
  let s = input
    .replace(CONTROL, " ")
    .replace(FORBIDDEN, " ")
    .replace(/[#^[\]|]/g, " ") // ламають [[посилання]] в Obsidian
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
  s = truncateBytes(s, MAX_NAME_BYTES).replace(/[.\s]+$/, "");
  if (s === "") s = fallback;
  if (RESERVED.test(s)) s = `${s}_`;
  return s;
}

/** Нормалізований шлях теки з очищенням кожного сегмента (для створення). */
export function sanitizeFolder(input: string): string {
  // Нова тека: заборонені символи замінюються (як у назвах нотаток), а не відхиляються.
  const n = normalizeRel(input, false);
  if (n === "") return "";
  return n
    .split("/")
    .map((seg) => {
      const s = sanitizeName(seg, "");
      if (s === "") throw new NotesError("invalid", `Bad folder name: ${seg}`);
      return s;
    })
    .join("/");
}
