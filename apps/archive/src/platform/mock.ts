import { MemoryFs, Vault } from "@study/vault";

/** Браузерний vault з демо-записами для `pnpm --filter @study/archive dev` і скріншотів. */
export async function createMockVault(): Promise<Vault> {
  const fs = new MemoryFs();
  const day = 86_400_000;
  let now = new Date(Date.now() - 2 * day);
  const vault = new Vault(fs, "/Inbox", { deviceKind: "pc", clock: () => now });
  const seed = async (text: string, note?: string) => {
    await vault.createItem({ text, ...(note ? { note } : {}) });
    now = new Date(now.getTime() + 5 * 3_600_000);
  };
  await seed("https://github.com/tauri-apps/tauri");
  await seed("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "подивитися ввечері");
  await seed("Ідея: тижневий огляд бюджету по неділях — агент збирає витрати й підписки.");
  await seed("https://www.tripwire.sh/dither-kit");
  now = new Date(Date.now() - 30 * 60_000);
  const article = await vault.createItem({ text: "https://example.com/5x5-strength-program" });
  await vault.saveFetched(article.item.id, {
    content:
      "# 5×5: проста силова програма\n\nТри тренування на тиждень, п'ять підходів по п'ять повторень.",
    source: { title: "5×5: проста силова програма" },
  });
  await vault.setPinned(article.item.id, true);
  now = new Date();
  return vault;
}
