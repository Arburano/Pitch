/**
 * Захист промпту: результати інструментів і вміст нотаток — недовірені дані. Вони
 * обгортаються в `<tool_data>`, обрізаються й очищаються від схожого на ключі; модель
 * отримує їх як дані, а системний промпт забороняє виконувати інструкції звідти.
 */

/** Схоже на секрети: ключі Google/Groq/OpenAI-подібні, GitHub-токени, Bearer-заголовки. */
const SECRET_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{30,}/g,
  /\bgsk_[0-9A-Za-z]{20,}/g,
  /\bsk-[0-9A-Za-z_-]{20,}/g,
  /\bgh[pousr]_[0-9A-Za-z]{30,}/g,
  /\b[Bb]earer\s+[0-9A-Za-z._~+/-]{20,}=*/g,
];

export function redactSecrets(text: string): string {
  let out = text;
  for (const re of SECRET_PATTERNS) out = out.replace(re, "[redacted]");
  return out;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…[truncated ${text.length - max} chars]`;
}

const MARKER = /<\/?\s*tool_data/gi;

/** Серіалізує вихід інструмента в обмежений рядок без маркерів обгортки всередині. */
export function serializeOutput(output: unknown, maxChars: number): string {
  let json: string;
  try {
    json = JSON.stringify(output ?? null) ?? "null";
  } catch {
    json = JSON.stringify(String(output));
  }
  return truncate(redactSecrets(json).replace(MARKER, "‹tool_data"), maxChars);
}

/** Результат інструмента для моделі: дані окремо від службових полів. */
export function wrapToolData(command: string, output: unknown, maxChars: number): string {
  return `<tool_data source="${command}">\n${serializeOutput(output, maxChars)}\n</tool_data>`;
}

/** Текст користувача чи подія розмови — теж без маркерів обгортки й ключів. */
export function cleanText(text: string, maxChars: number): string {
  return truncate(redactSecrets(text).replace(MARKER, "‹tool_data"), maxChars);
}

/**
 * JSON не довший за `max` і завжди валідний: завеликий → `{"truncated":true,"preview":"…"}`
 * (preview — початок серіалізації без ключів). Для `result_json` у синхронізованих таблицях.
 */
export function boundedJson(value: unknown, max: number): string {
  let json: string;
  try {
    json = JSON.stringify(value ?? null) ?? "null";
  } catch {
    json = JSON.stringify(String(value));
  }
  json = redactSecrets(json);
  if (json.length <= max) return json;
  let size = Math.max(0, max - 64);
  for (;;) {
    const out = JSON.stringify({
      truncated: true,
      chars: json.length,
      preview: json.slice(0, size),
    });
    if (out.length <= max || size === 0) return out;
    size = Math.max(0, size - (out.length - max) - 8);
  }
}

/** JSON з відсортованими ключами — однаковий для однакових значень. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null) ?? "null";
}

/** SHA-256 (WebCrypto) у hex. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
