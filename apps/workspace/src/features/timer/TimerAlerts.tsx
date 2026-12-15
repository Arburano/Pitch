import type { TimerView } from "@study/workspace-module";
import { useEffect, useRef } from "react";
import { useI18n } from "../../i18n";
import { useWorkspace } from "../../shared/data";
import { msUntilPlanned } from "../../shared/timer";

/**
 * Кінець помодоро: один setTimeout на плановий момент (не тік щосекунди). Видима вкладка —
 * тост і, якщо дозвіл уже дано, системне сповіщення; прихована — сповіщення одразу, тост —
 * коли вкладка знову стане видимою. Запис, що вже перевищив план при відкритті, не сповіщає.
 */
export function TimerAlerts({
  view,
  onNotice,
}: {
  view: TimerView | null;
  onNotice(text: string, delay?: number): void;
}) {
  const { t } = useI18n();
  // У Tauri — лише тост: на Android кінець помодоро сповіщає шторка (будильник у Kotlin, W7).
  const { browserNotifications } = useWorkspace();
  const seen = useRef(new Set<string>());
  const entry = view?.entry ?? null;
  const title = view?.taskTitle ?? view?.projectName ?? t("timer.taskNone");

  useEffect(() => {
    if (!entry) return;
    if (entry.kind !== "pomodoro" || seen.current.has(entry.id)) return;
    const wait = msUntilPlanned(entry, Date.now());
    if (wait === null) {
      // Уже понад план (відкрили сторінку пізніше) — не сповіщаємо заднім числом.
      if (entry.pausedAt === null) seen.current.add(entry.id);
      return;
    }
    let onVisible: (() => void) | null = null;
    const fire = () => {
      seen.current.add(entry.id);
      const text = t("timer.done", { title });
      if (
        browserNotifications &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        try {
          new Notification(text, {
            body: t("timer.doneBody", { n: entry.plannedMinutes ?? 0 }),
            tag: `ws-timer-${entry.id}`,
          });
        } catch (err) {
          // Android WebView без service worker кидає TypeError — лишається тост.
          console.warn("workspace: system notification failed", err);
        }
      }
      if (document.visibilityState === "visible") {
        onNotice(text, 0);
        return;
      }
      onVisible = () => {
        if (document.visibilityState !== "visible") return;
        document.removeEventListener("visibilitychange", onVisible as () => void);
        onVisible = null;
        onNotice(text, 0);
      };
      document.addEventListener("visibilitychange", onVisible);
    };
    const id = setTimeout(fire, wait);
    return () => {
      clearTimeout(id);
      if (onVisible) document.removeEventListener("visibilitychange", onVisible);
    };
  }, [entry, title, t, onNotice, browserNotifications]);

  return null;
}
