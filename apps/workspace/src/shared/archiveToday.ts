import { Item, ItemEntry, type Json } from "@study/vault";
import { addDays, deviceTimeZone, localDateOf, zonedToUtc } from "@study/workspace-module";
import { useEffect, useState } from "react";
import { type ArchiveRecent, getPlatform } from "../platform";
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
 * Нове в Archive для «З інших додатків»; дочитується, коли застосунок знову на екрані. Лише для
 * показу: не команда `ws.*`, бо агент не має бачити записи з тем «лише на пристрої».
 */
export function useArchiveToday(): ArchiveToday | null {
  const [value, setValue] = useState<ArchiveToday | null>(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const today = todayLocal();
      const tz = deviceTimeZone();
      const since = zonedToUtc(addDays(today, -6), null, tz);
      const { archive } = await getPlatform();
      const next = archiveToday(await archive.recent(since), today, tz);
      if (live) setValue(next);
    };
    const run = () => void load().catch((e) => console.error(e));
    run();
    document.addEventListener("visibilitychange", run);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", run);
    };
  }, []);
  return value;
}
