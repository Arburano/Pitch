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

export async function openVault(): Promise<{ vault: Vault; mock: boolean }> {
  if (!isTauri()) {
    const { createMockVault } = await import("./mock");
    return { vault: await createMockVault(), mock: true };
  }
  const [{ tauriFs }, root] = await Promise.all([import("./tauriFs"), inboxPath()]);
  const deviceKind = /Android|iPhone|iPad/.test(globalThis.navigator?.userAgent ?? "")
    ? "phone"
    : "pc";
  return { vault: new Vault(tauriFs, root.replace(/\\/g, "/"), { deviceKind }), mock: false };
}
