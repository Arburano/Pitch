/**
 * Заглушка `linkedom` для браузерної збірки Workspace (alias у vite.config.ts): агент бере з
 * `@study/providers` лише чат Gemini, а розбір сторінок (page.ts) тут не викликається.
 * Без заглушки пакет-індекс тягне ~1 МБ парсерів HTML у головний чанк.
 */
export function parseHTML(): never {
  throw new Error("HTML parsing is not available in the Workspace app");
}
