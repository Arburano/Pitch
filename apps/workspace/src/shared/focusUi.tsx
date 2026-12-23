import { Icon } from "@study/ui";
import { deviceTimeZone, wallOf } from "@study/workspace-module";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "../i18n";
import type { FocusStats } from "../platform/focus";
import { useAgentUi } from "./agent";
import { useWorkspace } from "./data";
import { type FocusSyncState, isOn } from "./focusSync";
import { ActionButton } from "./ui";

export function useFocusState(): FocusSyncState {
  const { focus } = useWorkspace();
  return useSyncExternalStore(focus.subscribe, focus.get);
}

/**
 * «План поверх застосунків: до 19:15» на «Плані дня», поки йде задача; або попередження, коли
 * бракує дозволу чи служба не запустилась. Режим вимкнено — нічого.
 */
export function FocusSign() {
  const { t } = useI18n();
  const agent = useAgentUi();
  const { settings, service, active } = useFocusState();
  if (!isOn(settings)) return null;
  if (service === "denied" || service === "stuck") {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3"
      >
        <span className="t-body flex min-w-0 flex-1 basis-56 items-center gap-2.5">
          <Icon name="warning" size={20} className="shrink-0 text-danger" />
          {t(service === "stuck" ? "block.sign.stuck" : "block.sign.denied")}
        </span>
        <ActionButton onClick={agent.openSettings}>{t("block.sign.fix")}</ActionButton>
      </div>
    );
  }
  if (service !== "running" || !active) return null;
  const remind = settings.mode === "remind";
  return (
    <p className="t-meta flex items-center gap-2 px-1 text-on-surface-variant tabular-nums">
      <Icon
        name={remind ? "notifications_active" : "view_timeline"}
        size={18}
        className="shrink-0 text-accent"
      />
      {active.until === null
        ? t(remind ? "block.sign.remindTimer" : "block.sign.timer")
        : t(remind ? "block.sign.remindUntil" : "block.sign.until", {
            time: wallOf(active.until, deviceTimeZone()).time,
          })}
    </p>
  );
}

const NO_STATS: FocusStats = { shows: [], closes: [] };

/** Скільки разів з'являлося вікно з планом і коли його закривали; `refresh` — перечитати. */
export function useFocusStats(date: string, refresh: unknown): FocusStats {
  const { focus } = useWorkspace();
  const [stats, setStats] = useState(NO_STATS);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh — тригер
  useEffect(() => {
    let alive = true;
    focus.stats(date).then(
      (x) => alive && setStats(x),
      (e: unknown) => {
        // Додаткова картка: без лічильника звіт дня лишається повним.
        console.warn("workspace: plan window statistics are unavailable", e);
        if (alive) setStats(NO_STATS);
      },
    );
    return () => {
      alive = false;
    };
  }, [focus, date, refresh]);
  return stats;
}

/** «Звіт дня»: по застосунках — скільки разів показано план і о котрій натиснуто «Закрити». */
export function PlanWindowStats({ stats, timeZone }: { stats: FocusStats; timeZone: string }) {
  const { t } = useI18n();
  const { shows, closes } = stats;
  if (shows.length === 0 && closes.length === 0) return null;
  const apps = new Map(shows.map((s) => [s.pkg, { label: s.label, shown: s.count }]));
  for (const c of closes) if (!apps.has(c.pkg)) apps.set(c.pkg, { label: c.label, shown: 0 });
  return (
    <section aria-label={t("block.stats")} className="rounded-2xl bg-surface p-4">
      <h2 className="t-task flex items-center gap-2 font-semibold">
        <Icon name="view_timeline" size={18} className="text-on-surface-muted" />
        {t("block.stats")}
      </h2>
      <p className="t-body mt-1 text-on-surface-variant tabular-nums">
        {t("block.statsTotal", {
          shown: shows.reduce((n, s) => n + s.count, 0),
          closed: closes.length,
        })}
      </p>
      <ul className="mt-2 flex flex-col">
        {[...apps].map(([pkg, a]) => {
          const mine = closes.filter((c) => c.pkg === pkg);
          return (
            <li key={pkg} className="border-t border-outline-variant py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="t-label truncate">{a.label}</span>
                <span className="t-meta shrink-0 text-on-surface-variant tabular-nums">
                  {t("block.statsApp", { shown: a.shown, closed: mine.length })}
                </span>
              </div>
              {mine.length > 0 && (
                <ul className="t-meta mt-1 flex flex-col gap-1 text-on-surface-muted">
                  {mine.map((c) => (
                    <li key={c.at} className="flex gap-2">
                      <span className="shrink-0 text-on-surface-variant tabular-nums">
                        {wallOf(c.at, timeZone).time}
                      </span>
                      <span className="min-w-0 truncate">{c.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <p className="t-caption mt-1 text-on-surface-muted">{t("block.statsNote")}</p>
    </section>
  );
}
