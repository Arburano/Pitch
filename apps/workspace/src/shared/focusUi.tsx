import { cn, Icon } from "@study/ui";
import { deviceTimeZone, wallOf } from "@study/workspace-module";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "../i18n";
import type { FocusAttempt } from "../platform/focus";
import { useAgentUi } from "./agent";
import { useWorkspace } from "./data";
import { type FocusSyncState, isBlocking } from "./focusSync";
import { ActionButton } from "./ui";

export function useFocusState(): FocusSyncState {
  const { focus } = useWorkspace();
  return useSyncExternalStore(focus.subscribe, focus.get);
}

/**
 * «Блокування: до 19:15» на «Плані дня», поки застосунки заблоковані; або попередження, коли
 * службу вимкнено (часто це робить сама система). Режим вимкнено — нічого.
 */
export function FocusSign() {
  const { t } = useI18n();
  const agent = useAgentUi();
  const { settings, service, active } = useFocusState();
  if (!isBlocking(settings)) return null;
  if (service === "disabled" || service === "stuck") {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3"
      >
        <span className="t-body flex min-w-0 flex-1 basis-56 items-center gap-2.5">
          <Icon name="warning" size={20} className="shrink-0 text-danger" />
          {t(service === "stuck" ? "block.sign.stuck" : "block.sign.disabled")}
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
        name={remind ? "notifications_active" : "block"}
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

/** «Звіт дня»: скільки спроб відкрити застосунки зупинено (лічильник плагіна, лише цей телефон). */
export function BlockedAttempts({ date, className }: { date: string; className?: string }) {
  const { t } = useI18n();
  const { focus } = useWorkspace();
  const [items, setItems] = useState<FocusAttempt[]>([]);
  useEffect(() => {
    let alive = true;
    focus.attempts(date).then(
      (x) => alive && setItems(x),
      (e: unknown) => {
        // Додаткова картка: без лічильника звіт дня лишається повним.
        console.warn("workspace: stopped attempts are unavailable", e);
        if (alive) setItems([]);
      },
    );
    return () => {
      alive = false;
    };
  }, [focus, date]);
  if (items.length === 0) return null;
  return (
    <section
      aria-label={t("block.attempts")}
      className={cn("rounded-2xl bg-surface p-4", className)}
    >
      <h2 className="t-task flex items-center gap-2 font-semibold">
        <Icon name="block" size={18} className="text-on-surface-muted" />
        {t("block.attempts")}
      </h2>
      <ul className="mt-2 flex flex-col">
        {items.map((a) => (
          <li key={a.pkg} className="flex items-baseline justify-between gap-3 py-1.5">
            <span className="t-label truncate">{a.label}</span>
            <span className="t-meta shrink-0 text-on-surface-variant tabular-nums">
              {t("block.attemptsN", { n: a.count })}
            </span>
          </li>
        ))}
      </ul>
      <p className="t-caption mt-1 text-on-surface-muted">{t("block.attemptsNote")}</p>
    </section>
  );
}
