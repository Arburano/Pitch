import type { ConnectorHost } from "@study/agent-module";
import { invoke } from "@tauri-apps/api/core";

/** Конектори живуть у Rust (`src-tauri/src/connectors.rs`): процеси, HTTP і токени — там. */
export const createTauriConnectors = (processes: boolean): ConnectorHost => ({
  processes,
  list: () => invoke("connectors_list"),
  save: (draft, token) =>
    invoke("connectors_save", {
      connector: { ...draft, id: draft.id ?? "" },
      token: token ?? null,
    }),
  remove: (id) => invoke("connectors_remove", { id }),
  tools: (id) => invoke("connector_tools", { id }),
  call: (id, tool, args) => invoke("connector_call", { id, tool, args }),
});
