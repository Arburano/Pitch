import { defineCommand } from "@study/commands";
import { readWsSettings, writeWsSetting } from "@study/db";
import { z } from "zod";
import type { WorkspaceCtx } from "./context";
import { TIME_RE } from "./dates";
import { uuidv5 } from "./uuid";

/**
 * Налаштування Workspace, спільні для всіх пристроїв (`ws_setting`, синхронізуються). Те, що
 * стосується одного пристрою (які сповіщення показувати), лишається в його `localStorage`.
 */
const EVENING_TIME = "ws.eveningTime";

export interface WorkspaceSettings {
  /** О котрій вечірній план, HH:MM; null — ще не змінювали, діє типовий час. */
  eveningTime: string | null;
}

const time = z.string().regex(TIME_RE, "HH:MM");

async function read({ store }: WorkspaceCtx): Promise<WorkspaceSettings> {
  const raw = (await readWsSettings(store)).get(EVENING_TIME)?.valueJson;
  try {
    const p = time.safeParse(JSON.parse(raw ?? "null"));
    return { eveningTime: p.success ? p.data : null };
  } catch {
    // Битий JSON з іншого пристрою — типове значення.
    return { eveningTime: null };
  }
}

export const settingsGet = defineCommand({
  id: "ws.settings.get",
  summary: "Settings shared by all devices: when the evening plan comes",
  input: z.object({}),
  mutates: false,
  run: (_i, ctx: WorkspaceCtx) => read(ctx),
});

export const settingsSet = defineCommand({
  id: "ws.settings.set",
  summary: "Change the settings shared by all devices",
  input: z.object({ eveningTime: time.describe("HH:MM local time") }),
  mutates: true,
  run: async (i, ctx: WorkspaceCtx) => {
    await writeWsSetting(
      ctx.store,
      await uuidv5(`ws:set:${EVENING_TIME}`),
      EVENING_TIME,
      i.eveningTime,
    );
    return read(ctx);
  },
});

export const settingsCommands = [settingsGet, settingsSet];
