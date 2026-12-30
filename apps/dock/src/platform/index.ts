import { createMockPlatform } from "./mock";
import { createTauriPlatform } from "./tauri";
import type { DockPlatform } from "./types";

export type { DockPlatform, Root, Saved } from "./types";

export const createPlatform = (): DockPlatform =>
  "__TAURI_INTERNALS__" in globalThis ? createTauriPlatform() : createMockPlatform();
