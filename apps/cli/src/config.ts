import { readFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join } from "node:path";

/** Де лежать дані екосистеми на цьому ПК. */
export interface LifeConfig {
  /** Тека `Inbox/` архіву (та, що синхронізується Syncthing). */
  inbox: string;
  /** Id цього ПК у `claimedBy` черги; типово `pc-<ім'я хоста>`. */
  deviceId: string;
}

export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  const base =
    env.XDG_CONFIG_HOME ??
    (process.platform === "win32" ? (env.APPDATA ?? homedir()) : join(homedir(), ".config"));
  return join(base, "lifeos", "config.json");
}

/** Порядок: змінна `LIFE_INBOX` → `config.json` → `~/Documents/ShareArchive/Inbox`. */
export async function loadConfig(env: NodeJS.ProcessEnv = process.env): Promise<LifeConfig> {
  let file: Partial<LifeConfig> = {};
  try {
    file = JSON.parse(await readFile(configPath(env), "utf8")) as Partial<LifeConfig>;
  } catch {
    // Немає файлу — беремо типові значення.
  }
  return {
    inbox: env.LIFE_INBOX ?? file.inbox ?? join(homedir(), "Documents", "ShareArchive", "Inbox"),
    deviceId: env.LIFE_DEVICE_ID ?? file.deviceId ?? `pc-${hostname().toLowerCase()}`,
  };
}
