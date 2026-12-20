// Буфер обміну, завантаження й відкриття файлів у браузері. У Tauri (S10) — системний
// діалог збереження через platform; екрани кличуть лише ці функції.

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

/** Завантажити текст файлом (у Завантаження браузера). */
export function downloadText(fileName: string, text: string, type = "text/markdown"): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch (e) {
    console.error("sport: download failed", e);
    return false;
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
