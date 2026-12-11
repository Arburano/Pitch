import { Vault } from "@study/vault";

/** Чи працюємо всередині Tauri (а не в браузері з mock-платформою). */
export const isTauri = (): boolean => "__TAURI_INTERNALS__" in globalThis;

const INBOX_KEY = "archive.inboxPath";

/** Тека `Inbox/`: з налаштувань, інакше `Documents/ShareArchive/Inbox` (як у Flutter-версії). */
async function inboxPath(): Promise<string> {
  const saved = globalThis.localStorage?.getItem(INBOX_KEY);
  if (saved) return saved;
  const { documentDir, join } = await import("@tauri-apps/api/path");
  return join(await documentDir(), "ShareArchive", "Inbox");
}

let toSrc: ((path: string) => string) | null = null;

/** URL локального файлу для `<img>` (asset-протокол Tauri); у браузері файлів немає. */
export function fileSrc(path: string): string | null {
  return toSrc ? toSrc(path) : null;
}

export async function openVault(): Promise<{ vault: Vault; mock: boolean }> {
  if (!isTauri()) {
    const { createMockVault } = await import("./mock");
    return { vault: await createMockVault(), mock: true };
  }
  const [{ tauriFs }, { convertFileSrc }, root] = await Promise.all([
    import("./tauriFs"),
    import("@tauri-apps/api/core"),
    inboxPath(),
  ]);
  toSrc = convertFileSrc;
  const deviceKind = /Android|iPhone|iPad/.test(globalThis.navigator?.userAgent ?? "")
    ? "phone"
    : "pc";
  return { vault: new Vault(tauriFs, root.replace(/\\/g, "/"), { deviceKind }), mock: false };
}
