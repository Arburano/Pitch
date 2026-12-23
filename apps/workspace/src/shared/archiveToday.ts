import { Item, ItemEntry, type Json } from "@study/vault";
import { addDays, deviceTimeZone, localDateOf, zonedToUtc } from "@study/workspace-module";
import { useEffect, useRef, useState } from "react";
import { type ArchiveHost, type ArchiveRecent, getPlatform } from "../platform";
import { todayLocal } from "./format";

export interface ArchiveToday {
  today: number;
  /** Разом із сьогодні — 7 днів. */
  week: number;
  /** Останній запис; без назви й тексту — `undefined`. */
  title: string | undefined;
}

const MAX_TITLE = 120;

/** Та сама назва, що й у стрічці Archive; для тексту без назви — перший непорожній рядок. */
export function lastTitle(last: ArchiveRecent["last"]): string | undefined {
  if (!last) return undefined;
  let entry: ItemEntry;
  try {
    entry = new ItemEntry(new Item(JSON.parse(last.json) as Json, ""), last.text);
  } catch {
    return undefined;
  }
  const line = (entry.title ?? entry.preview).split("\n").find((l) => l.trim() !== "");
  if (line === undefined) return undefined;
  const chars = [...line.trim()];
  return chars.length > MAX_TITLE ? `${chars.slice(0, MAX_TITLE).join("")}…` : chars.join("");
}

/** `null` — Archive на пристрої немає або він порожній. */
export function archiveToday(r: ArchiveRecent, today: string, tz: string): ArchiveToday | null {
  if (!r.available || (r.times.length === 0 && !r.last)) return null;
  return {
    today: r.times.filter((ms) => localDateOf(ms, tz) === today).length,
    week: r.times.length,
    title: lastTitle(r.last),
  };
}

/**
 * Archive на цьому пристрої; `read` перечитується, коли застосунок знову на екрані. Лише для
 * показу: не команда `ws.*`, бо агент не має бачити записи з тем «лише на пристрої».
 */
function useArchive<T>(key: string, read: (host: ArchiveHost) => Promise<T>): T | null {
  const [value, setValue] = useState<{ key: string; data: T } | null>(null);
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    let live = true;
    const run = () => {
      if (document.visibilityState !== "visible") return;
      getPlatform()
        .then((p) => latest.current(p.archive))
        .then((data) => live && setValue({ key, data }))
        .catch((e) => console.error("workspace: reading Archive failed", e));
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", run);
    };
  }, [key]);
  return value?.key === key ? value.data : null;
}

/** «Сьогодні» → «З інших додатків». */
export const useArchiveToday = (): ArchiveToday | null =>
  useArchive("today", async (host) => {
    const today = todayLocal();
    const tz = deviceTimeZone();
    return archiveToday(await host.recent(zonedToUtc(addDays(today, -6), null, tz)), today, tz);
  });

/** Скільки збережено за дати `from…to` (включно); `null` — Archive немає або він порожній. */
export function archiveCount(
  r: ArchiveRecent,
  from: string,
  to: string,
  tz: string,
): number | null {
  if (!r.available || (r.times.length === 0 && !r.last)) return null;
  const end = zonedToUtc(addDays(to, 1), null, tz);
  return r.times.filter((ms) => ms >= zonedToUtc(from, null, tz) && ms < end).length;
}

export const useArchiveCount = (from: string, to: string): number | null =>
  useArchive(`${from}…${to}`, async (host) => {
    const tz = deviceTimeZone();
    return archiveCount(await host.recent(zonedToUtc(from, null, tz)), from, to, tz);
  });
