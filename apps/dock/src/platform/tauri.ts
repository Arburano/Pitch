import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { modelEmbedder } from "./model/embedder";
import { indexedDbStore } from "./store";
import type { AgentQuery, DockPhone, DockPlatform, Root, Scan, Sharing } from "./types";

/** Міст із MainActivity.kt: дозвіл на файли запитується системним екраном. */
interface AndroidAccess {
  granted(): boolean;
  request(): void;
}

const androidPhone = (access: AndroidAccess): DockPhone => ({
  granted: () => access.granted(),
  request: () => access.request(),
  folderChoices: () => invoke<Root[]>("dock_folder_choices"),
  bin: () => invoke<{ count: number; bytes: number }>("dock_bin"),
  restore: () => invoke<number>("dock_bin_restore"),
  empty: () => invoke("dock_bin_empty"),
});

export function createTauriPlatform(): DockPlatform {
  const access = (globalThis as { DockAccess?: AndroidAccess }).DockAccess;
  const phone = access ? androidPhone(access) : null;
  const url = (path: string) => convertFileSrc(path);
  return {
    mock: false,
    store: indexedDbStore(),
    embedder: modelEmbedder(url),
    roots: () => invoke<Root[]>("dock_roots"),
    addFolder: (path) => invoke<Root[]>("dock_add_folder", path ? { path } : {}),
    phone,
    sync: {
      folder: () => invoke<string | null>("dock_sync_folder"),
      pick: (path) => invoke("dock_sync_pick", path ? { path } : {}),
      off: () => invoke("dock_sync_off"),
      write: (entries) => invoke("dock_sync_write", { entries }),
      read: () => invoke<string[]>("dock_sync_read"),
    },
    removeFolder: (path) => invoke<Root[]>("dock_remove_folder", { path }),
    scan: () => invoke<Scan>("dock_scan"),
    url,
    hash: (path) => invoke<string>("dock_hash", { path }),
    trash: (files) => invoke<string[]>("dock_trash", { files }),
    reveal: phone ? null : (path) => invoke("dock_reveal", { path }),
    agent: phone
      ? null
      : {
          sharing: () => invoke<Sharing>("dock_sharing"),
          setSharing: (sharing) => invoke("dock_set_sharing", { sharing }),
          serve(handle) {
            const stop = listen<AgentQuery>("agent-search", ({ payload }) => {
              void handle(payload)
                .then((answer) => invoke("dock_answer", { ...answer }))
                .catch((error) => console.error(error));
            });
            return () => void stop.then((unlisten) => unlisten());
          },
        },
    autostart: phone
      ? null
      : {
          get: () => invoke<boolean>("dock_autostart"),
          set: (on) => invoke("dock_set_autostart", { on }),
        },
  };
}
