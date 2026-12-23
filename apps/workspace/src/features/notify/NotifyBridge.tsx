import {
  AgentError,
  type AnswerResult,
  type Message,
  type QuestionView,
  type Thread,
} from "@study/agent-module";
import { CommandError } from "@study/commands";
import { type NoteSummary, NotesError } from "@study/notes-module";
import {
  type DayPlanResult,
  deviceTimeZone,
  type PresenceResult,
  type ProjectWithStats,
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
import { errorMessage, useWorkspace } from "../../shared/data";
import { inboxNotes } from "../../shared/evening";
import { onAgentReply } from "../../shared/notifyEvents";
import {
  agentNote,
  checkinNote,
  notifyLabels,
  questionNote,
  reminderNotes,
  timerNote,
} from "../../shared/notifyPayload";
import { notifyPrefs } from "../../shared/notifyPrefs";
import {
  type ApplyDeps,
  appliedStore,
  applyAction,
  type OpenTarget,
  planQueue,
  timerIdStore,
} from "../../shared/notifyQueue";
import {
  buildDayNote,
  readSentDay,
  shadeDates,
  withoutSlotReminders,
  writeSentDay,
} from "../../shared/shadePlan";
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
 * Міст шторки сповіщень (W7, рішення 11): шле в плагін таймер, розклад задач по одній (W8f),
 * нагадування, швидкий запис і відповіді агента у фоні; застосовує дії зі шторки з черги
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
  const { invoke, mutate, mutateAt, version, focus } = useWorkspace();
  // Вікно з планом працює за тим самим розкладом, навіть коли сповіщення вимкнено (W8k).
  const watching = useSyncExternalStore(focus.subscribe, () => focus.get().settings.mode !== "off");
  const timer = useTimerActions();
  const tasks = useTaskActions();
  const agent = useAgentUi();
  const prefs = useSyncExternalStore(notifyPrefs.subscribe, notifyPrefs.get);
  const view = timer.current;

  // Повернення в застосунок: перерахувати розклад задач і нагадування, застосувати чергу.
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

  // Дії зі шторки, зроблені без застосунку, ще в черзі: доки їх не застосовано, таймер і
  // розклад з бази стерли б те, що Kotlin уже показує.
  const [drained, setDrained] = useState(false);

  // Таймер: після кожного перечитування `ws.timer.current` (мутації в застосунку й зі шторки).
  useEffect(() => {
    if (!drained) return;
    let alive = true;
    const taskId = view?.entry.taskId;
    // Задачу видалено — теж «закрита».
    const closed = taskId
      ? invoke<TaskView>("ws.task.get", { id: taskId }).then(
          (x) => x.status === "done" || x.status === "cancelled",
          () => true,
        )
      : Promise.resolve(false);
    closed
      .then(async (taskDone) => {
        const note = timerNote(view, Date.now(), t("timer.title"));
        if (alive) await host.timer(note && { ...note, taskDone });
      })
      .catch(warn("timer"));
    return () => {
      alive = false;
    };
  }, [host, view, t, drained, invoke]);

  // «Чим я зайнятий»: із бази після кожної зміни (і з іншого пристрою), до розкладу задач.
  // biome-ignore lint/correctness/useExhaustiveDependencies: version і resumes — тригери
  useEffect(() => {
    if (!drained) return;
    let alive = true;
    invoke<PresenceResult>("ws.day.presence")
      .then(async (p) => {
        if (alive) await host.checkin(checkinNote(p.checkin), prefs.checkin);
      })
      .catch(warn("checkin"));
    return () => {
      alive = false;
    };
  }, [host, invoke, version, resumes, drained, prefs.checkin]);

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

  // Розклад задач на кілька днів і нагадування — після змін задач, плану й при поверненні.
  // biome-ignore lint/correctness/useExhaustiveDependencies: version і resumes — тригери перерахунку
  useEffect(() => {
    if (!drained) return;
    let alive = true;
    const id = setTimeout(async () => {
      try {
        const now = Date.now();
        const timeZone = deviceTimeZone();
        const open = await invoke<TaskView[]>("ws.task.list", { open: true });
        const notes = prefs.evening
          ? await invoke<NoteSummary[]>("notes.list", {
              folder: inboxFolder,
              recursive: true,
            }).catch((e: unknown): NoteSummary[] => {
              warn("notes")(e);
              return [];
            })
          : [];
        const show = { task: prefs.task, morning: prefs.morning, nudges: prefs.nudges };
        const plans: DayPlanResult[] = [];
        let projects: ProjectWithStats[] = [];
        let done: TaskView[] = [];
        if (show.task || show.morning || prefs.evening || watching) {
          projects = await invoke<ProjectWithStats[]>("ws.project.list", { all: true });
          for (const date of shadeDates(now, timeZone)) {
            plans.push(await invoke<DayPlanResult>("ws.day.plan", { date }));
          }
          done = (await invoke<TodayResult>("ws.today")).done;
        }
        if (!alive) return;
        const storage = globalThis.localStorage ?? null;
        const prev = readSentDay(storage);
        const day = buildDayNote({
          plans,
          tasks: open,
          projects,
          now,
          t,
          locale,
          show,
          evening: prefs.evening
            ? {
                time: prefs.eveningTime,
                seen: prefs.eveningSeen,
                tasks: open,
                notes: inboxNotes(notes).length,
              }
            : null,
          focus: watching,
          done,
          prev,
        });
        await host.schedule(day, document.visibilityState === "visible");
        writeSentDay(storage, day);
        const reminders = reminderNotes(open, now, t, locale, timeZone);
        await host.reminders(withoutSlotReminders(reminders, day));
      } catch (e) {
        warn("schedule/reminders")(e);
      }
    }, 300);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [
    host,
    invoke,
    version,
    resumes,
    drained,
    inboxFolder,
    prefs.task,
    prefs.morning,
    prefs.evening,
    prefs.eveningTime,
    prefs.eveningSeen,
    prefs.nudges,
    watching,
    t,
    locale,
  ]);

  // Відповідь агента, поки застосунок у фоні, — у шторку з полем відповіді.
  useEffect(
    () =>
      onAgentReply((threadId) => {
        if (document.visibilityState === "visible") return;
        invoke<{ thread: Thread; messages: Message[]; questions: QuestionView[] }>(
          "agent.thread.get",
          { id: threadId },
        )
          .then((r) =>
            host.agentReply(
              agentNote(
                r.thread,
                r.messages,
                t("agent.title"),
                questionNote(r.questions, Date.now()),
              ),
            ),
          )
          .catch(warn("agent"));
      }),
    [host, invoke, t],
  );

  const timerIds = useMemo(() => timerIdStore(globalThis.localStorage ?? null), []);

  // Як застосовувати дії зі шторки — завжди найсвіжіші замикання (ref).
  const deps = useRef<ApplyDeps | null>(null);
  deps.current = {
    mutateAt: (at, id, input) => mutateAt(at, id, input),
    mutate: (id, input) => mutate(id, input),
    currentTimerId: async () =>
      (await invoke<TimerView | null>("ws.timer.current", {}))?.entry.id ?? null,
    startTask: async (at, taskId, minutes) => {
      const current = await invoke<TimerView | null>("ws.timer.current", {});
      if (current?.entry.taskId === taskId) return current.entry.id;
      const task = await invoke<TaskView>("ws.task.get", { id: taskId });
      if (task.status === "done" || task.status === "cancelled") return null;
      const started = await mutateAt<TimerView>(at, "ws.timer.start", {
        taskId,
        kind: "pomodoro",
        minutes,
      });
      return started.entry.id;
    },
    timerIds,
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
    answer: async (at, input) => {
      let r: AnswerResult;
      try {
        // Хід агента — окремо: мережа не повинна тримати «зараз» і чергу.
        r = await mutateAt<AnswerResult>(at, "agent.answer", {
          ...input,
          via: "notification",
          continue: false,
        });
      } catch (e) {
        // Натиснута кнопка не повинна зникнути мовчки (питання вже закрили чи змінили).
        if (isFinal(e)) onNotice(t("notify.askFailed", { message: errorMessage(e) }));
        throw e;
      }
      if (r.failed.length) onNotice(t("question.failed", { n: r.failed.length }));
      if (r.question.origin === "agent" && !r.already) void agent.retry(r.question.threadId);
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
        case "plan":
          go({ tab: "today", view: "plan" });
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
        case "evening":
          void agent.openEvening(target.id);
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
      setDrained(true);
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
