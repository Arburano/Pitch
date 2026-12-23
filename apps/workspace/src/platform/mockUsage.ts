import {
  type AppSession,
  addDays,
  clipSpan,
  deviceTimeZone,
  localDateOf,
  zonedToUtc,
} from "@study/workspace-module";
import type { UsageHost } from "./usage";

export type FakeUsageMode = "granted" | "denied" | "unsupported" | "error";

export interface FakeUsage extends UsageHost {
  /** Сценарії e2e міняють стан на льоту. */
  mode: FakeUsageMode;
}

const APPS = {
  tg: ["org.telegram.messenger", "Telegram"],
  yt: ["com.google.android.youtube", "YouTube"],
  web: ["com.android.chrome", "Chrome"],
  ide: ["com.foxdebug.acode", "Acode"],
  ig: ["com.instagram.android", "Instagram"],
  anki: ["com.ichi2.anki", "AnkiDroid"],
  mail: ["com.google.android.gm", "Gmail"],
} as const;

/** Початок (місцевий), хвилини, застосунок. Між сеансами — справжні прогалини. */
type Row = readonly [string, number, keyof typeof APPS];

/** Будні й вихідні — різні; непарний день тижня зсуває вечір, щоб дні не були однакові. */
const WEEKDAY: readonly Row[] = [
  ["07:12", 6, "tg"],
  ["07:18", 9, "web"],
  ["07:41", 14, "anki"],
  ["08:03", 0.6, "tg"],
  ["08:24", 11, "yt"],
  ["09:10", 3, "tg"],
  ["09:14", 22, "ide"],
  ["09:38", 8, "web"],
  ["09:52", 6, "yt"],
  ["10:15", 4, "mail"],
  ["10:40", 17, "ide"],
  ["12:31", 24, "yt"],
  ["12:57", 5, "tg"],
  ["15:06", 2, "tg"],
  ["15:20", 12, "web"],
  ["17:45", 16, "ig"],
  ["18:20", 7, "tg"],
  ["19:12", 9, "web"],
  ["19:34", 21, "ide"],
  ["19:56", 5, "yt"],
  ["20:02", 3, "tg"],
  ["20:06", 2, "web"],
  ["20:25", 1.5, "tg"],
  ["20:31", 12, "ide"],
  ["21:05", 38, "yt"],
  ["21:44", 6, "tg"],
  ["22:10", 19, "ig"],
];
const WEEKEND: readonly Row[] = [
  ["01:20", 25, "yt"],
  // Восени в ніч переходу часу потрапляє в обидві години 03:00.
  ["02:50", 75, "tg"],
  ["09:20", 13, "tg"],
  ["09:35", 27, "yt"],
  ["11:04", 6, "web"],
  ["13:15", 18, "web"],
  ["14:02", 4, "tg"],
  ["16:30", 41, "yt"],
  ["18:12", 9, "ig"],
  ["19:40", 26, "ide"],
  ["20:20", 5, "tg"],
  ["21:15", 52, "yt"],
];

/** Скільки днів подій «пам'ятає» система. */
const REMEMBERED_DAYS = 7;

function daySessions(date: string, timeZone: string): AppSession[] {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const weekend = weekday === 0 || weekday === 6;
  const shift = weekday % 2 ? 4 : 0;
  return (weekend ? WEEKEND : WEEKDAY).map(([at, minutes, app]) => {
    const [pkg, label] = APPS[app];
    const startMs = zonedToUtc(date, at, timeZone) + shift * 60_000;
    return { pkg, label, startMs, endMs: startMs + minutes * 60_000 };
  });
}

/** Вигадані сеанси для браузерного демо (той самий день — ті самі дані). */
export function createFakeUsage(mode: FakeUsageMode = "granted"): FakeUsage {
  const fake: FakeUsage = {
    mode,
    status: async () => ({
      supported: fake.mode !== "unsupported",
      granted: fake.mode === "granted" || fake.mode === "error",
    }),
    async openSettings() {
      if (fake.mode === "unsupported") return false;
      fake.mode = "granted";
      return true;
    },
    async sessions(fromMs, toMs) {
      if (fake.mode === "error") throw new Error("sessions failed: demo error");
      const timeZone = deviceTimeZone();
      const today = localDateOf(toMs, timeZone);
      const range = {
        startMs: Math.max(fromMs, zonedToUtc(addDays(today, -REMEMBERED_DAYS), null, timeZone)),
        endMs: toMs,
      };
      const sessions: AppSession[] = [];
      for (let i = REMEMBERED_DAYS; i >= 0; i--) {
        for (const s of daySessions(addDays(today, -i), timeZone)) {
          const c = clipSpan(s, range);
          if (c) sessions.push(c);
        }
      }
      return { fromMs: range.startMs, toMs, sessions };
    },
  };
  return fake;
}
