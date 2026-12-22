import type { SyncState } from "@study/sync";
import { useSyncExternalStore } from "react";
import { type TFunction, useI18n } from "../i18n";
import { useSport } from "./data";

export function useSyncState(): SyncState {
  const { sync } = useSport();
  return useSyncExternalStore(sync.subscribe, sync.getState, sync.getState);
}

const dayOf = (ms: number) => new Date(ms).toDateString();

/** «щойно», «о 14:05» (сьогодні), «12 груд., 14:05»; null — «ще не було». */
export function syncWhen(t: TFunction, locale: string, at: number | null, now = Date.now()) {
  if (at === null) return t("sync.never");
  if (now - at < 60_000) return t("sync.justNow");
  const time = new Date(at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (dayOf(at) === dayOf(now)) return t("sync.today", { time });
  const day = new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short" });
  return `${day}, ${time}`;
}

/** Рядок стану: у рейці ПК і в налаштуваннях. */
export function syncStatus(t: TFunction, locale: string, s: SyncState): string {
  if (!s.loaded || !s.url || !s.hasKey) return t("sync.notConfigured");
  if (s.syncing) return t("sync.running");
  if (s.error) return t("sync.failed", { reason: t(`sync.error.${s.error}`) });
  return t("sync.last", { when: syncWhen(t, locale, s.lastSyncAt) });
}

/** Стан синхронізації в сайдбарі ПК. */
export function SyncLine() {
  const { t, locale } = useI18n();
  const state = useSyncState();
  return <p className="t-body-md text-on-surface-variant">{syncStatus(t, locale, state)}</p>;
}
