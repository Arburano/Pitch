import { join, type VaultFs } from "./fs";

/** Вміст `Inbox/.stignore` (docs/port/fixtures/ui-trash-backup.json): кеші й тимчасові файли не синхронізуються. */
export const STIGNORE_TEXT =
  "// Share Archive: local caches and temporary files\n.cache\n*.tmp\n*.partial\n";

/** Перезаписує `Inbox/.stignore` без питань. */
export async function writeStignore(fs: VaultFs, root: string): Promise<void> {
  await fs.mkdir(root);
  await fs.writeText(join(root, ".stignore"), STIGNORE_TEXT);
}
