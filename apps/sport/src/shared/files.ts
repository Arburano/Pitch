// Буфер обміну, збереження й відкриття файлів. Збереження — через platform (браузер:
// завантаження, Tauri: системний діалог); екрани кличуть лише ці функції.
import { getPlatform } from "../platform";

/** Скопіювати текст; false — браузер не дав доступу (показати запасний шлях). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    console.warn("sport: clipboard write failed", e);
    return false;
  }
}

/** Прочитати буфер; null — немає доступу або порожньо. */
export async function pasteText(): Promise<string | null> {
  try {
    const text = await navigator.clipboard.readText();
    return text || null;
  } catch (e) {
    console.warn("sport: clipboard read failed", e);
    return null;
  }
}

/**
 * Зберегти текст файлом: у браузері — завантаження, у Tauri — діалог «Зберегти як» (Rust).
 * `saved` — збережено, `cancelled` — користувач закрив діалог, `failed` — помилка (у консолі).
 */
export async function saveText(
  fileName: string,
  text: string,
  kind: "md" | "json" = "md",
): Promise<"saved" | "cancelled" | "failed"> {
  try {
    const { files } = await getPlatform();
    return (await files.save(fileName, kind, text)) === null ? "cancelled" : "saved";
  } catch (e) {
    console.error("sport: save failed", e);
    return "failed";
  }
}

/** Найбільший файл відповіді, який читаємо (команда приймає до 200 000 символів). */
export const MAX_REPLY_BYTES = 400_000;

/** Відкрити текстовий файл (.json / .md / .txt) через системний вибір файлу. */
export function openTextFile(
  accept = ".json,.md,.txt,application/json,text/plain",
): Promise<{ name: string; text: string } | "too_big" | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (file.size > MAX_REPLY_BYTES) return resolve("too_big");
      file.text().then(
        (text) => resolve({ name: file.name, text }),
        (e: unknown) => {
          console.error("sport: could not read the file", e);
          resolve(null);
        },
      );
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}
