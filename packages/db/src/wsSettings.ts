import { eq } from "drizzle-orm";
import { createRepository, type Row } from "./repository";
import { wsSetting } from "./schema";
import type { LocalStore } from "./store";

export type WsSettingRow = Row<typeof wsSetting>;

/** Налаштування Workspace й агента за ключем. */
export async function readWsSettings(store: LocalStore): Promise<Map<string, WsSettingRow>> {
  const rows = await createRepository(store, wsSetting).list();
  const out = new Map<string, WsSettingRow>();
  // Два пристрої могли створити рядок з різними id — береться найновіший rev.
  for (const r of rows) {
    const cur = out.get(r.key);
    if (!cur || r.rev > cur.rev) out.set(r.key, r);
  }
  return out;
}

/** `id` — детермінований від ключа: той самий ключ на двох пристроях — один рядок. */
export async function writeWsSetting(
  store: LocalStore,
  id: string,
  key: string,
  value: unknown,
): Promise<void> {
  const repo = createRepository(store, wsSetting);
  const json = JSON.stringify(value);
  const existing = (await readWsSettings(store)).get(key);
  if (existing) {
    if (existing.valueJson !== json) await repo.update(existing.id, { valueJson: json });
    return;
  }
  // Рядок із цим id (навіть м'яко видалений) уже є — новий отримує випадковий id.
  const taken = await store.db
    .select({ id: wsSetting.id })
    .from(wsSetting)
    .where(eq(wsSetting.id, id))
    .get();
  await repo.insert({ ...(taken ? {} : { id }), key, valueJson: json });
}
