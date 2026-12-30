import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { modelEmbedder } from "./model/embedder";
import { indexedDbStore } from "./store";
import type { AgentQuery, DockPlatform, Root, Scan, Sharing } from "./types";

export function createTauriPlatform(): DockPlatform {
  const url = (path: string) => convertFileSrc(path);
  return {
    mock: false,
    store: indexedDbStore(),
    embedder: modelEmbedder(url),
    roots: () => invoke<Root[]>("dock_roots"),
    addFolder: () => invoke<Root[]>("dock_add_folder"),
    removeFolder: (path) => invoke<Root[]>("dock_remove_folder", { path }),
    scan: () => invoke<Scan>("dock_scan"),
    url,
    hash: (path) => invoke<string>("dock_hash", { path }),
    trash: (files) => invoke<string[]>("dock_trash", { files }),
    reveal: (path) => invoke("dock_reveal", { path }),
    agent: {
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
    autostart: {
      get: () => invoke<boolean>("dock_autostart"),
      set: (on) => invoke("dock_set_autostart", { on }),
    },
  };
}
