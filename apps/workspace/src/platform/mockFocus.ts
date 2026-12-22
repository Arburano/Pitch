import { isNeverBlocked } from "@study/workspace-module";
import { type FocusState, focusAt } from "../shared/focusRule";
import type { FocusApp, FocusConfig, FocusHost } from "./focus";

/** `on` — усе дозволено; `off` — дозволів немає; `stuck` — дозволено, але служба не запустилась. */
export type FakeFocusMode = "on" | "off" | "stuck" | "unsupported" | "error";

export interface FakeFocus extends FocusHost {
  /** Сценарії e2e міняють стан на льоту. */
  mode: FakeFocusMode;
  /** Що вже дозволив «власник». */
  allowed: { usage: boolean; overlay: boolean };
  /** Що пішло б у плагін. */
  config: FocusConfig | null;
}

const app = (pkg: string, label: string, browser = false): FocusApp => ({
  pkg,
  label,
  browser,
  locked: isNeverBlocked(pkg),
});

const APPS: readonly FocusApp[] = [
  app("com.foxdebug.acode", "Acode"),
  app("com.ichi2.anki", "AnkiDroid"),
  app("com.android.chrome", "Chrome", true),
  app("com.google.android.gm", "Gmail"),
  app("com.instagram.android", "Instagram"),
  app("com.spotify.music", "Spotify"),
  app("org.telegram.messenger", "Telegram"),
  app("com.zhiliaoapp.musically", "TikTok"),
  app("app.lifeos.workspace", "Workspace"),
  app("com.google.android.youtube", "YouTube"),
  app("com.google.android.apps.messaging", "Повідомлення"),
  app("com.android.settings", "Налаштування"),
  app("com.google.android.dialer", "Телефон"),
];

/** План поверх застосунків для браузерного демо: рішення — `focusAt` за тим, що пішло в шторку. */
export function createFakeFocus(mode: FakeFocusMode, shade: () => FocusState): FakeFocus {
  const fake: FakeFocus = {
    mode,
    allowed: { usage: mode !== "off", overlay: mode !== "off" },
    config: null,
    async status() {
      const active = activeOf(shade());
      return {
        supported: fake.mode !== "unsupported",
        ...fake.allowed,
        exact: true,
        running: active !== null && (fake.mode === "on" || fake.mode === "error"),
        active,
      };
    },
    async configure(config) {
      fake.config = config;
    },
    async apps() {
      if (fake.mode === "error") throw new Error("apps failed: demo error");
      return [...APPS];
    },
    async openSettings(kind) {
      if (fake.mode === "unsupported") return false;
      // «Власник» дозволив і повернувся.
      if (kind === "usage" || kind === "overlay") fake.allowed[kind] = true;
      if (fake.allowed.usage && fake.allowed.overlay && fake.mode === "off") fake.mode = "on";
      return true;
    },
    stats: async (date) => {
      if (fake.mode !== "on") return { shows: [], closes: [] };
      const at = (time: string) => new Date(`${date}T${time}:00`).getTime();
      const yt = { pkg: "com.google.android.youtube", label: "YouTube" };
      const ig = { pkg: "com.instagram.android", label: "Instagram" };
      return {
        shows: [
          { ...yt, count: 4 },
          { ...ig, count: 2 },
        ],
        closes: [
          { ...yt, at: at("10:42"), title: "Урок: Present Perfect" },
          { ...yt, at: at("10:55"), title: "Урок: Present Perfect" },
          { ...ig, at: at("17:20"), title: "Оплатити інтернет" },
        ].filter((c) => c.at <= Date.now()),
      };
    },
  };
  return fake;
}

function activeOf(state: FocusState) {
  const { task } = focusAt(state, {}, Date.now());
  return (
    task && { taskId: task.taskId, title: task.name, byTimer: task.byTimer, until: task.until }
  );
}
