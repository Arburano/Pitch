import { Icon } from "@study/ui";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import { useI18n } from "../../i18n";
import type { NotifyHost } from "../../platform";
import type { NotifyStatus } from "../../platform/notify";
import { errorMessage } from "../../shared/data";
import { type NotifyPrefs, notifyPrefs } from "../../shared/notifyPrefs";
import { ActionButton } from "../../shared/ui";

/**
 * Налаштування шторки (W7): дозвіл POST_NOTIFICATIONS (явна кнопка), поточна задача, підказки, ранковий план, швидкий запис,
 * приватність на заблокованому екрані, точні будильники для нагадувань. Лише там, де є хост
 * (Android; у браузерному демо — фейк з поясненням).
 */
export function NotifySection({ host }: { host: NotifyHost }) {
  const { t } = useI18n();
  const prefs = useSyncExternalStore(notifyPrefs.subscribe, notifyPrefs.get);
  const [status, setStatus] = useState<NotifyStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  /** Дія (запит дозволу, системні налаштування), потім — свіжий стан. */
  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        setStatus(await host.status());
      } catch (err) {
        setMessage(t("settings.notifyError", { message: errorMessage(err) }));
      }
    },
    [host, t],
  );

  // Після системних налаштувань (дозвіл, точні будильники) стан перечитується.
  useEffect(() => {
    void run(async () => {});
    const on = () => {
      if (document.visibilityState === "visible") void run(async () => {});
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [run]);

  const granted = status?.permission === "granted";
  const denied = status?.permission === "denied";
  const set = (patch: Partial<NotifyPrefs>) => notifyPrefs.set(patch);

  return (
    <section className="flex flex-col gap-3">
      <h3 className="t-section text-on-surface-muted">{t("settings.notify")}</h3>
      <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <p className="t-meta flex items-center gap-2 text-on-surface-variant">
          <Icon
            name={granted ? "notifications_active" : "notifications_off"}
            size={18}
            className={granted ? "text-accent" : "text-on-surface-muted"}
          />
          {status === null
            ? "…"
            : granted
              ? t("settings.notifyGranted")
              : denied
                ? t("settings.notifyDenied")
                : t("settings.notifyPrompt")}
        </p>
        {status && !granted && (
          <div className="flex flex-wrap gap-2">
            {denied ? (
              <ActionButton
                tone="secondary"
                onClick={() => void run(() => host.openSettings("notifications"))}
              >
                {t("settings.notifyOpenSystem")}
              </ActionButton>
            ) : (
              <ActionButton
                tone="accent"
                icon="notifications"
                onClick={() => void run(() => host.requestPermission())}
              >
                {t("settings.notifyAllow")}
              </ActionButton>
            )}
          </div>
        )}
        <Toggle
          checked={prefs.task}
          onChange={(v) => set({ task: v })}
          note={t("settings.notifyTaskNote")}
        >
          {t("settings.notifyTask")}
        </Toggle>
        <Toggle
          checked={prefs.task && prefs.nudges}
          disabled={!prefs.task}
          onChange={(v) => set({ nudges: v })}
          note={t(prefs.task ? "settings.notifyNudgesNote" : "settings.notifyNudgesOff")}
        >
          {t("settings.notifyNudges")}
        </Toggle>
        <Toggle
          checked={prefs.morning}
          onChange={(v) => set({ morning: v })}
          note={t("settings.notifyMorningNote")}
        >
          {t("settings.notifyMorning")}
        </Toggle>
        <Toggle
          checked={prefs.quick}
          onChange={(v) => set({ quick: v })}
          note={t("settings.notifyQuickNote")}
        >
          {t("settings.notifyQuick")}
        </Toggle>
        <Toggle
          checked={prefs.checkin}
          onChange={(v) => set({ checkin: v })}
          note={t("settings.notifyCheckinNote")}
        >
          {t("settings.notifyCheckin")}
        </Toggle>
        <Toggle checked={prefs.hidePrivate} onChange={(v) => set({ hidePrivate: v })}>
          {t("settings.notifyHide")}
        </Toggle>
        {status &&
          (status.exactAlarms ? (
            <p className="t-meta text-on-surface-muted">{t("settings.notifyExactOn")}</p>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="t-meta text-on-surface-variant">{t("settings.notifyExactOff")}</p>
              <div className="flex flex-wrap gap-2">
                <ActionButton
                  tone="outline"
                  onClick={() => void run(() => host.openSettings("exactAlarms"))}
                >
                  {t("settings.notifyExactAllow")}
                </ActionButton>
              </div>
            </div>
          ))}
        {message && (
          <p role="status" className="t-meta text-on-surface-variant">
            {message}
          </p>
        )}
        {host.fake && <p className="t-meta text-on-surface-muted">{t("settings.notifyFake")}</p>}
      </div>
    </section>
  );
}

export function Toggle({
  checked,
  disabled = false,
  onChange,
  note,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange(v: boolean): void;
  note?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={id}
        className="t-body flex min-h-11 cursor-pointer items-center justify-between gap-3"
      >
        <span>{children}</span>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={note ? `${id}-note` : undefined}
          className="h-5 w-5 shrink-0 accent-accent"
        />
      </label>
      {note && (
        <p id={`${id}-note`} className="t-meta text-on-surface-muted">
          {note}
        </p>
      )}
    </div>
  );
}
