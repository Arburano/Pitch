import { AgentError, type Message, type Thread } from "@study/agent-module";
import { CommandError } from "@study/commands";
import { NotesError } from "@study/notes-module";
import {
  deviceTimeZone,
  type TaskView,
  type TimerView,
  type TodayResult,
  WorkspaceError,
} from "@study/workspace-module";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import type { NotifyHost } from "../../platform";
import { useAgentUi } from "../../shared/agent";
import { noteTitleFrom, threadTitleFrom } from "../../shared/agentFormat";
import { useWorkspace } from "../../shared/data";
import { onAgentReply } from "../../shared/notifyEvents";
import {
  agentNote,
  notifyLabels,
  reminderNotes,
  timerNote,
  todayNote,
} from "../../shared/notifyPayload";
import { notifyPrefs } from "../../shared/notifyPrefs";
import {
  type ApplyDeps,
  appliedStore,
  applyAction,
  type OpenTarget,
  planQueue,
} from "../../shared/notifyQueue";
import { useTimerActions } from "../../shared/timerActions";
import { useTaskActions } from "../../shared/ui";

/**
 * Помилка команди, яку повтор не виправить (валідація, «не знайдено», конфлікт, відповідь
 * агента з помилкою вже в розмові) — дія прибирається з черги. Інші (база ще не відкрита,
 * лише читання, збій ФС) лишаються до наступного відкриття.
 */
const isFinal = (e: unknown) =>
  e instanceof WorkspaceError ||
  e instanceof CommandError ||
  e instanceof NotesError ||
  e instanceof AgentError;

const warn = (what: string) => (e: unknown) => console.warn(`workspace: notify ${what}`, e);

/**
 * Міст шторки сповіщень (W7, рішення 11): шле в плагін таймер, підсумок «Сьогодні», розклад
 * нагадувань, швидкий запис і відповіді агента у фоні; застосовує дії зі шторки з черги
 * (`drain` → команди як користувач → `ack`) при запуску, поверненні в застосунок і за сигналом.
 * Без хоста (ПК) нічого не робить.
 */
export function NotifyBridge(props: { inboxFolder: string; onNotice(text: string): void }) {
  const { notify } = useWorkspace();
  if (!notify) return null;
  return <Bridge host={notify} {...props} />;
}

function Bridge({
  host,
  inboxFolder,
  onNotice,
}: {
  host: NotifyHost;
  inboxFolder: string;
  onNotice(text: string): void;
}) {
  const { t, locale } = useI18n();
  const { invoke, mutate, mutateAt, version } = useWorkspace();
  const timer = useTimerActions();
  const tasks = useTaskActions();
  const agent = useAgentUi();
  const prefs = useSyncExternalStore(notifyPrefs.subscribe, notifyPrefs.get);
  const view = timer.current;

  // Повернення в застосунок: перерахувати «Сьогодні» й нагадування, застосувати чергу.
  const [resumes, setResumes] = useState(0);
  useEffect(() => {
    const on = () => {
      if (document.visibilityState === "visible") setResumes((n) => n + 1);
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  // Мова підписів і приватність на заблокованому екрані.
  useEffect(() => {
    host
      .configure({ hidePrivate: prefs.hidePrivate, labels: notifyLabels(t) })
      .catch(warn("configure"));
  }, [host, t, prefs.hidePrivate]);

  useEffect(() => {
    host.quick(prefs.quick).catch(warn("quick"));
  }, [host, prefs.quick]);

  // Таймер: після кожного перечитування `ws.timer.current` (мутації в застосунку й зі шторки).
  useEffect(() => {
    host.timer(timerNote(view, Date.now(), t("timer.title"))).catch(warn("timer"));
  }, [host, view, t]);

  // Перший старт таймера — запит дозволу (далі — лише кнопкою в налаштуваннях).
  const hasTimer = view !== null;
  useEffect(() => {
    if (!hasTimer || notifyPrefs.get().askedOnTimer) return;
    notifyPrefs.set({ askedOnTimer: true });
    host
      .status()
      .then((s) =>
        s.permission === "prompt" || s.permission === "prompt-with-rationale"
          ? host.requestPermission()
          : s,
      )
      .catch(warn("permission"));
  }, [host, hasTimer]);

  // «Сьогодні» й нагадування — після змін задач і при поверненні в застосунок.
  // biome-ignore lint/correctness/useExhaustiveDependencies: version і resumes — тригери перерахунку
  useEffect(() => {
    let alive = true;
    const id = setTimeout(async () => {
      try {
        const today = prefs.today ? await invoke<TodayResult>("ws.today", {}) : null;
        if (!alive) return;
        await host.today(today ? todayNote(today, t) : null);
        const open = await invoke<TaskView[]>("ws.task.list", { open: true });
        if (!alive) return;
        await host.reminders(reminderNotes(open, Date.now(), t, locale, deviceTimeZone()));
      } catch (e) {
        warn("today/reminders")(e);
      }
    }, 300);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [host, invoke, version, resumes, prefs.today, t, locale]);

  // Відповідь агента, поки застосунок у фоні, — у шторку з полем відповіді.
  useEffect(
    () =>
      onAgentReply((threadId) => {
        if (document.visibilityState === "visible") return;
        invoke<{ thread: Thread; messages: Message[] }>("agent.thread.get", { id: threadId })
          .then((r) => host.agentReply(agentNote(r.thread, r.messages, t("agent.title"))))
          .catch(warn("agent"));
      }),
    [host, invoke, t],
  );

  // Як застосовувати дії зі шторки — завжди найсвіжіші замикання (ref).
  const deps = useRef<ApplyDeps | null>(null);
  deps.current = {
    mutateAt: (at, id, input) => mutateAt(at, id, input),
    mutate: (id, input) => mutate(id, input),
    currentTimerId: async () =>
      (await invoke<TimerView | null>("ws.timer.current", {}))?.entry.id ?? null,
    sendAgent: async (threadId, text) => {
      const out = await agent.send({
        threadId,
        text,
        context: [],
        ...(threadId ? {} : { title: threadTitleFrom(text, t("agent.newThread")) }),
      });
      // Помилка агента вже в розмові (картка «Повторити»); інша — лишити в черзі.
      if (!out.ok && !out.error) throw new Error("agent message was not sent");
    },
    noteInput: (text) => ({
      folder: inboxFolder,
      title: noteTitleFrom(text, t("notify.quickNoteTitle")),
      body: text,
    }),
    open: (target: OpenTarget) => {
      switch (target.target) {
        case "today":
          go({ tab: "today" });
          break;
        case "timer":
          timer.open();
          break;
        case "task":
          tasks.open(target.id);
          break;
        case "agent":
          agent.open(target.id);
          break;
        case "app":
          break;
      }
    },
  };

  const applied = useMemo(() => appliedStore(globalThis.localStorage ?? null), []);
  const draining = useRef(false);
  const again = useRef(false);
  const drain = useCallback(async () => {
    if (draining.current) {
      again.current = true;
      return;
    }
    draining.current = true;
    try {
      do {
        again.current = false;
        const plan = planQueue(await host.drain(), applied.all());
        const done = [...plan.drop];
        let changed = 0;
        for (const a of plan.todo) {
          const d = deps.current;
          if (!d) break;
          try {
            const r = await applyAction(a, d);
            if (r === "applied" && a.kind !== "open") changed += 1;
          } catch (e) {
            if (!isFinal(e)) {
              // Спробуємо при наступному відкритті; порядок дій зберігається.
              console.error(`workspace: notification action ${a.kind} failed, kept`, e);
              break;
            }
            console.warn(`workspace: notification action ${a.kind} dropped`, e);
          }
          // Спершу запам'ятати, потім прибрати з черги: збій між ними не повторить дію.
          applied.add(a.id);
          done.push(a.id);
        }
        if (done.length) await host.ack(done);
        if (changed > 0 && document.visibilityState === "visible") {
          onNotice(t("notify.applied", { n: changed }));
        }
      } while (again.current);
    } catch (e) {
      console.error("workspace: notification queue failed", e);
    } finally {
      draining.current = false;
    }
  }, [host, applied, onNotice, t]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: resumes — тригер
  useEffect(() => {
    void drain();
  }, [drain, resumes]);

  useEffect(() => {
    let off: (() => void) | null = null;
    let dead = false;
    host
      .listen(() => void drain())
      .then((f) => {
        if (dead) f();
        else off = f;
      })
      .catch(warn("listen"));
    return () => {
      dead = true;
      off?.();
    };
  }, [host, drain]);

  return null;
}
