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
  const show = await vault.createProject("Show", { description: "Ідеї для шоу" });
  const fetched = async (text: string, title: string, body: string, topic?: boolean) => {
    const r = await vault.createItem({ text });
    await vault.saveFetched(r.item.id, { content: `# ${title}\n\n${body}`, source: { title } });
    if (topic) await vault.setProjects(r.item.id, [show.id]);
    now = new Date(now.getTime() + 2 * 3_600_000);
    return r.item.id;
  };
  now = new Date(Date.now() - 9 * day);
  await seed("https://github.com/tauri-apps/tauri");
  now = new Date(Date.now() - day - 6 * 3_600_000);
  await fetched(
    "https://dou.ua/lenta/articles/growth-marketing/",
    "Growth-маркетинг: як перетворити залучення користувачів на зростання",
    "Growth-маркетинг: як перетворити залучення користувачів на зростання продукту, а не лише трафіку.",
    true,
  );
  await fetched(
    "https://x.com/Unknown_Game2/status/1",
    "Discussion on an upcoming first-person mystery exploration game",
    "X (formerly Twitter) · https://x.com/Unknown_Game2 - Unknown@Unknown_Game2",
    true,
  );
  await seed("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "подивитися ввечері");
  await seed("Ідея: тижневий огляд бюджету по неділях — агент збирає витрати й підписки.");
  now = new Date(Date.now() - 3 * 3_600_000);
  const post = await fetched(
    "https://www.youtube.com/post/UgkxyuoOfC8IMyQBQLnIS-_h2Z5ZgTYzq-lq",
    "YouTube: CleverMind",
    "Пост спільноти з картинкою і посиланнями на джерела.",
  );
  await vault.setPinned(post, true);
  now = new Date(Date.now() - 30 * 60_000);
  const article = await vault.createItem({ text: "https://example.com/5x5-strength-program" });
  await vault.saveFetched(article.item.id, {
    content:
      "# 5×5: проста силова програма\n\nТри тренування на тиждень, п'ять підходів по п'ять повторень.",
    source: { title: "5×5: проста силова програма" },
  });
  now = new Date();
  return vault;
}
