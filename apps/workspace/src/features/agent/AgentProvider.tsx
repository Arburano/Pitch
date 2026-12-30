import {
  AgentError,
  type ContextChip,
  type EveningPost,
  type ProposalView,
  type SendResult,
  type Thread,
} from "@study/agent-module";
import type { NoteSummary } from "@study/notes-module";
import { useLayoutClass } from "@study/ui";
import type { EveningReview, ProjectWithStats } from "@study/workspace-module";
import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { go, type Route, type Tab } from "../../app/route";
import { useI18n } from "../../i18n";
import { type AgentUi, AgentUiContext, type SendOutcome } from "../../shared/agent";
import { threadTitleFrom } from "../../shared/agentFormat";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { eveningContext, eveningSay, inboxNotes } from "../../shared/evening";
import { todayLocal } from "../../shared/format";
import { INBOX_FOLDER } from "../../shared/notes";
import { titleOfPath } from "../../shared/notesFormat";
import { emitAgentReply } from "../../shared/notifyEvents";
import type { NoticeAction } from "../../shared/ui";
import { ProposalEditSheet } from "./ProposalEditSheet";
import { SettingsSheet } from "./SettingsSheet";
import { TeamSheet } from "./TeamSheet";

/** Права панель агента за замовчуванням: розгорнута на «Сьогодні», згорнута на інших вкладках. */
const DOCK_DEFAULT: Record<Tab, boolean> = {
  today: true,
  projects: false,
  notes: false,
  review: false,
  agent: false,
};

/**
 * Стан агента в UI: поточна розмова, відповіді, що очікуються, чипи контексту екрана, права
 * панель (ПК), шторки «Налаштування» і «Змінити пропозицію». Усі дії — через команди `agent.*`
 * реєстру (`useWorkspace().mutate`), моделі UI не бачить.
 */
export function AgentProvider({
  route,
  onNotice,
  children,
}: {
  route: Route;
  onNotice(text: string, action?: NoticeAction): void;
  children: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { mutate, invoke, refresh } = useWorkspace();
  const layout = useLayoutClass();
  const [threadId, setThreadId] = useState<string | null>(null);
  const [pending, setPending] = useState<Record<string, string>>({});
  const [asleep, setAsleep] = useState(false);
  /** Вибір користувача (розгорнув / згорнув) діє на всіх вкладках; до нього — за вкладкою. */
  const [dockPref, setDockPref] = useState<boolean | null>(null);
  const dockOpen = dockPref ?? DOCK_DEFAULT[route.tab];
  const [editing, setEditing] = useState<ProposalView | null>(null);
  const [settings, setSettings] = useState<null | "main" | "model">(null);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [teamOpen, setTeamOpen] = useState(false);
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });

  // Контекст останнього «предметного» екрана: на вкладці «Агент» лишається той, звідки прийшли.
  const lastContext = useRef<ContextChip[]>([]);
  const routeChips = useMemo<ContextChip[]>(() => {
    const today: ContextChip = { kind: "today", ref: "", title: t("agent.chip.today") };
    if (route.tab === "agent") return [today, ...lastContext.current];
    let extra: ContextChip[] = [];
    if (route.tab === "projects" && route.projectId) {
      const name = projects.data?.find((p) => p.id === route.projectId)?.name;
      extra = [{ kind: "project", ref: route.projectId, title: name ?? route.projectId }];
    } else if (route.tab === "notes" && route.notes?.view === "note") {
      extra = [{ kind: "note", ref: route.notes.path, title: titleOfPath(route.notes.path) }];
    }
    lastContext.current = extra;
    return [today, ...extra];
  }, [route, projects.data, t]);

  const docked = layout === "expanded" && route.tab !== "agent";
  const open = useCallback(
    (id: string | null) => {
      setThreadId(id);
      if (docked) setDockPref(true);
      else go(id ? { tab: "agent", threadId: id } : { tab: "agent" });
    },
    [docked],
  );

  const fail = useCallback(
    (e: unknown, threadId: string | null): SendOutcome => {
      if (e instanceof AgentError) {
        // Відповідь-помилка вже в розмові — перечитати, картка помилки покаже «Повторити».
        refresh();
        setAsleep(e.code === "quota" || e.code === "network");
        // Лише код: текст може містити введене користувачем; ключів у ньому немає (cleanText).
        if (e.code === "internal" || e.code === "bad_response") {
          console.warn(`workspace: agent reply failed (${e.code})`);
        }
        return { ok: false, threadId: e.threadId ?? threadId, error: e };
      }
      console.error("workspace: agent request failed", e);
      onNotice(
        e instanceof ReadOnlyError
          ? t("readonly.error")
          : t("agent.error.send", { message: errorMessage(e) }),
      );
      return { ok: false, threadId, error: null };
    },
    [refresh, onNotice, t],
  );

  const send = useCallback<AgentUi["send"]>(
    async ({ threadId: id, text, context, title, onThread }) => {
      let target = id;
      try {
        if (!target) {
          const th = await mutate<Thread>("agent.thread.create", {
            title: title ?? threadTitleFrom(text, t("agent.newThread")),
            ...(agentId ? { agentId } : {}),
          });
          target = th.id;
          onThread?.(target);
        }
      } catch (e) {
        return fail(e, null);
      }
      const tid = target;
      setPending((p) => ({ ...p, [tid]: text }));
      try {
        const result = await mutate<SendResult>("agent.send", { threadId: tid, text, context });
        setAsleep(false);
        // Застосунок у фоні — відповідь покаже шторка (W7).
        emitAgentReply(tid);
        return { ok: true, threadId: tid, result };
      } catch (e) {
        return fail(e, tid);
      } finally {
        setPending(({ [tid]: _, ...rest }) => rest);
      }
    },
    [mutate, fail, t, agentId],
  );

  const retry = useCallback<AgentUi["retry"]>(
    async (id) => {
      setPending((p) => ({ ...p, [id]: "" }));
      try {
        const result = await mutate<SendResult>("agent.send", { threadId: id, retry: true });
        setAsleep(false);
        emitAgentReply(id);
        return { ok: true, threadId: id, result };
      } catch (e) {
        return fail(e, id);
      } finally {
        setPending(({ [id]: _, ...rest }) => rest);
      }
    },
    [mutate, fail],
  );

  /** Розмова з назвою `title` (найновіша) або нова. */
  const threadNamed = useCallback(
    async (title: string): Promise<string> => {
      const list = await invoke<Thread[]>("agent.thread.list", { limit: 200 });
      const found = list.find((x) => x.title === title);
      if (found) return found.id;
      return (await mutate<Thread>("agent.thread.create", { title })).id;
    },
    [invoke, mutate],
  );

  /** Відкрити розмову з назвою `title` і надіслати шаблонний запит. */
  const askIn = useCallback(
    async (title: string, text: string) => {
      let id: string;
      try {
        id = await threadNamed(title);
      } catch (e) {
        fail(e, null);
        return;
      }
      open(id);
      await send({
        threadId: id,
        text,
        context: [{ kind: "today", ref: "", title: t("agent.chip.today") }],
      });
    },
    [threadNamed, open, send, fail, t],
  );

  const planDay = useCallback(
    () => askIn(t("agent.planThread"), t("agent.planPrompt")),
    [askIn, t],
  );

  const postEvening = useCallback<AgentUi["postEvening"]>(
    async (date) => {
      const [r, notes] = await Promise.all([
        invoke<EveningReview>("ws.day.evening", { date }),
        // Тека нотаток недоступна — повідомлення однаково приходить.
        invoke<NoteSummary[]>("notes.list", { folder: INBOX_FOLDER, recursive: true }).catch(
          (): NoteSummary[] => [],
        ),
      ]);
      const count = inboxNotes(notes).length;
      return mutate<EveningPost | null>("agent.evening.post", {
        date,
        text: eveningSay(r, count, todayLocal(), locale, t),
        threadTitle: t("evening.thread"),
        context: eveningContext(r, { folder: INBOX_FOLDER, count }),
      });
    },
    [invoke, mutate, locale, t],
  );

  const openEvening = useCallback<AgentUi["openEvening"]>(
    async (date) => {
      try {
        const r = await postEvening(date);
        // Розмову цього вечора видалили — просто агент.
        open(r?.thread.id ?? null);
      } catch (e) {
        fail(e, null);
        open(null);
      }
    },
    [postEvening, open, fail],
  );

  const planWeek = useCallback<AgentUi["planWeek"]>(
    (from, to, range) =>
      askIn(t("agent.planWeekThread"), t("agent.planWeekPrompt", { from, to, range })),
    [askIn, t],
  );

  const askReview = useCallback<AgentUi["askReview"]>(
    async ({ period, from, to }, range) => {
      let id: string;
      try {
        id = await threadNamed(t("agent.reviewThread"));
      } catch (e) {
        return fail(e, null);
      }
      return send({
        threadId: id,
        text: t("agent.reviewPrompt", {
          period: t(`agent.period.${period}`),
          range,
          from,
          to,
        }),
        context: [{ kind: "today", ref: "", title: t("agent.chip.today") }],
      });
    },
    [threadNamed, send, fail, t],
  );

  const value = useMemo<AgentUi>(
    () => ({
      threadId,
      setThreadId,
      pending,
      asleep,
      routeChips,
      send,
      retry,
      open,
      planDay,
      postEvening,
      openEvening,
      planWeek,
      askReview,
      edit: setEditing,
      openSettings: () => setSettings("main"),
      agentId,
      setAgentId,
      openTeam: () => setTeamOpen(true),
      openModels: () => setSettings("model"),
      dockOpen,
      setDockOpen: setDockPref,
      notice: onNotice,
    }),
    [
      threadId,
      pending,
      asleep,
      routeChips,
      send,
      retry,
      open,
      planDay,
      postEvening,
      openEvening,
      planWeek,
      askReview,
      dockOpen,
      onNotice,
      agentId,
    ],
  );

  return (
    <AgentUiContext.Provider value={value}>
      {children}
      <ProposalEditSheet proposal={editing} onClose={() => setEditing(null)} />
      <TeamSheet open={teamOpen} onClose={() => setTeamOpen(false)} />
      <SettingsSheet
        open={settings !== null}
        view={settings ?? "main"}
        onView={(v) => setSettings(v)}
        onClose={() => setSettings(null)}
      />
    </AgentUiContext.Provider>
  );
}
