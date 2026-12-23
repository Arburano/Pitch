import {
  deviceTimeZone,
  localDateOf,
  type WorkspaceSettings,
  zonedToUtc,
} from "@study/workspace-module";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { useCommand, useWorkspace } from "../../shared/data";
import { eveningDue } from "../../shared/evening";
import { DEFAULT_NOTIFY_PREFS, notifyPrefs } from "../../shared/notifyPrefs";

/** `setTimeout` довший за добу не потрібен: ефект перезапускається щогодини. */
const HOUR = 60 * 60_000;
/** Тап по сповіщенню сам відкриває розмову — тоді тост зайвий. */
const OPENING_MS = 2000;

/**
 * Вечірнє повідомлення, поки застосунок відкрито (і на ПК, де системної шторки немає): о
 * вибраній годині Іскра пише в розмову «План на завтра» і показує тост «Відкрити». Закритий
 * застосунок будить системне сповіщення — воно відкриває ту саму розмову.
 */
export function EveningPoster() {
  const { t } = useI18n();
  const { readOnly, mutate } = useWorkspace();
  const agent = useAgentUi();
  const { evening, eveningTime } = useSyncExternalStore(notifyPrefs.subscribe, notifyPrefs.get);
  const shared = useCommand<WorkspaceSettings>("ws.settings.get", {});
  const sharedTime = shared.status === "ready" ? shared.data.eveningTime : undefined;
  const [tick, setTick] = useState(0);
  /** Вечір, повідомлення якого вже точно є: не читати задачі після кожного повернення. */
  const posted = useRef("");
  const deps = useRef({ agent, t });
  deps.current = { agent, t };

  useEffect(() => {
    const on = () => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  // Час змінили на іншому пристрої — він прийшов із синхронізацією. Ще ніде не збережений час,
  // змінений лише тут (до появи спільного), стає спільним.
  useEffect(() => {
    if (sharedTime === undefined) return;
    const local = notifyPrefs.get().eveningTime;
    if (sharedTime) {
      if (sharedTime !== local) notifyPrefs.set({ eveningTime: sharedTime });
    } else if (!readOnly && local !== DEFAULT_NOTIFY_PREFS.eveningTime) {
      mutate("ws.settings.set", { eveningTime: local }).catch((e: unknown) =>
        console.warn("workspace: could not share the evening time", e),
      );
    }
  }, [sharedTime, readOnly, mutate]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick — перерахунок за часом і поверненням
  useEffect(() => {
    if (!evening || readOnly) return;
    const timeZone = deviceTimeZone();
    const now = Date.now();
    const date = eveningDue(now, eveningTime, timeZone);
    // Невидиме вікно не показує тоста — повідомлення з'явиться після повернення.
    if (date && date !== posted.current && document.visibilityState === "visible") {
      deps.current.agent.postEvening(date).then(
        (r) => {
          posted.current = date;
          if (!r?.created) return;
          setTimeout(() => {
            if (notifyPrefs.get().eveningSeen >= date) return;
            const { agent: ui, t: tr } = deps.current;
            ui.notice(tr("evening.title"), {
              label: tr("evening.open"),
              ttl: 12_000,
              run: () => void ui.openEvening(date),
            });
          }, OPENING_MS);
        },
        (e: unknown) => console.warn("workspace: the evening message failed", e),
      );
    }
    const at = zonedToUtc(localDateOf(now, timeZone), eveningTime, timeZone);
    const wait = at > now ? Math.min(at - now, HOUR) : HOUR;
    const id = setTimeout(() => setTick((n) => n + 1), wait);
    return () => clearTimeout(id);
  }, [evening, eveningTime, readOnly, tick]);
  return null;
}
