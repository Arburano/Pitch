import { defineCommand, type RunMeta } from "@study/commands";
import { getMeta, setMeta } from "@study/db";
import { z } from "zod";
import type { WorkspaceCtx } from "./context";
import { WorkspaceError } from "./errors";
import { FOCUS_MODES, type FocusMode, isNeverBlocked } from "./focus";
import { isAgent } from "./usageCommands";

/**
 * Команди `ws.focus.*` (W8k). Налаштування — лише цього пристрою (`local_meta`, не синхронізується).
 * Агенту заборонені політикою (`ws.focus.` у `DEFAULT_POLICY.deny`) і ще раз тут: що блокувати на
 * власному телефоні, вирішує тільки власник.
 */

const META_KEY = "ws.focus.settings";
const MAX_APPS = 300;

export interface FocusSettings {
  mode: FocusMode;
  /** Пакети, які власник підтвердив; null — список ще не підтверджено, нічого не блокується. */
  apps: string[] | null;
}

const stored = z.object({
  mode: z.enum(FOCUS_MODES).catch("off"),
  apps: z.array(z.string()).nullable().catch(null),
});
const OFF: FocusSettings = { mode: "off", apps: null };

function ownerOnly(ctx: WorkspaceCtx, meta?: RunMeta) {
  if (isAgent(ctx, meta)) {
    throw new WorkspaceError("forbidden", "App blocking is not available to the agent");
  }
}

async function read(ctx: WorkspaceCtx): Promise<FocusSettings> {
  const raw = await getMeta(ctx.store.db, META_KEY);
  if (raw === null) return OFF;
  try {
    const p = stored.safeParse(JSON.parse(raw));
    return p.success ? p.data : OFF;
  } catch {
    // Битий запис — вимкнено: блокування не повинно вмикатися саме.
    return OFF;
  }
}

export const focusGet = defineCommand({
  id: "ws.focus.get",
  summary: "App blocking settings of this device: mode and the confirmed apps",
  input: z.object({}),
  mutates: false,
  run: async (_input, ctx: WorkspaceCtx, meta): Promise<FocusSettings> => {
    ownerOnly(ctx, meta);
    return read(ctx);
  },
});

export const focusSet = defineCommand({
  id: "ws.focus.set",
  summary:
    "Change app blocking settings of this device; apps that must never be blocked are dropped",
  input: z.object({
    mode: z.enum(FOCUS_MODES).optional(),
    apps: z.array(z.string().trim().min(1).max(255)).max(MAX_APPS).optional(),
  }),
  mutates: true,
  run: async (input, ctx: WorkspaceCtx, meta): Promise<FocusSettings> => {
    ownerOnly(ctx, meta);
    const prev = await read(ctx);
    const next: FocusSettings = {
      mode: input.mode ?? prev.mode,
      apps: input.apps ? [...new Set(input.apps)].filter((p) => !isNeverBlocked(p)) : prev.apps,
    };
    await setMeta(ctx.store.db, META_KEY, JSON.stringify(next));
    return next;
  },
});

export const focusCommands = [focusGet, focusSet];
