/** Префікси задач EmbeddingGemma 2 (картка моделі): без них точність пошуку нижча. */
export const queryText = (query: string): string => `task: search result | query: ${query}`;

export const documentText = (text: string, title = "none"): string =>
  `title: ${title.replace(/[|\n]+/g, " ").trim() || "none"} | text: ${text}`;

/**
 * Ріже текст на шматки по абзацах (далі — по реченнях і словах), із невеликим перекриттям.
 * 1200 символів ≈ 300–600 токенів: з великим запасом до вікна моделі (8K).
 */
export function chunkText(text: string, size = 1200, overlap = 150): string[] {
  const clean = text.replace(/\r\n?/g, "\n").trim();
  if (!clean) return [];
  const chunks: string[] = [];
  let start = 0;
  while (clean.length - start > size) {
    const window = clean.slice(start, start + size);
    const cut = [
      window.lastIndexOf("\n\n"),
      window.lastIndexOf("\n"),
      window.lastIndexOf(". "),
      window.lastIndexOf(" "),
    ].find((i) => i > size / 2);
    const end = start + (cut === undefined ? size : cut + 1);
    chunks.push(clean.slice(start, end).trim());
    // Перекриття починається з цілого слова й завжди просуває вперед.
    const back = Math.max(end - overlap, start + 1);
    const word = clean.indexOf(" ", back);
    start = word > 0 && word < end ? word + 1 : end;
  }
  chunks.push(clean.slice(start).trim());
  return chunks.filter(Boolean);
}
