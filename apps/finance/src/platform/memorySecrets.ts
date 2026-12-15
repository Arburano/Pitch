import type { SecretKey, SecretsHost } from "./index";

/** Демо: ключ лише в пам'яті вкладки (не localStorage, не IndexedDB) — до перезавантаження. */
export function memorySecrets(): SecretsHost {
  const values = new Map<SecretKey, string>();
  return {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => {
      if (value) values.set(key, value);
      else values.delete(key);
    },
  };
}
