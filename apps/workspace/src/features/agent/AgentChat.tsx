import type {
  ContextChip,
  Message,
  ProposalView,
  QuestionView,
  Thread,
  TraceRef,
} from "@study/agent-module";
import type { NoteSummary } from "@study/notes-module";
import { cn, Icon, useLayoutClass } from "@study/ui";
import { deviceTimeZone, localDateOf, type TaskView } from "@study/workspace-module";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import {
  clockOf,
  errorOf,
  nearBottom,
  noteTitleFrom,
  proposalsOf,
  type ToolTrace,
  wikiIndex,
} from "../../shared/agentFormat";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { useNotesActions } from "../../shared/notes";
import { AgentMark, useTaskActions } from "../../shared/ui";
import { Markdown, type MarkdownHandlers } from "../notes/Markdown";
import { INBOX_FOLDER } from "../notes/NotesSheets";
import { ProposalCard } from "./ProposalCard";
import { QuestionCard } from "./QuestionCard";

interface ThreadData {
  thread: Thread;
  messages: Message[];
  proposals: ProposalView[];
  questions?: QuestionView[];
}

/**
 * Розмова з агентом (07, D1): повідомлення, рядки активності з чипами-посиланнями, markdown
 * відповіді (той самий безпечний рендерер, що й нотатки), картки пропозицій, помилки з
 * «Повторити», чипи контексту, поле вводу й швидкі «Як нотатку» / «Як задачу».
 * `page` — вкладка «Агент» (прокручується сторінка, поле липне знизу); `panel` — права панель ПК.
 */
export function AgentChat({
  threadId,
  variant,
  onThread,
}: {
  threadId: string | null;
  variant: "page" | "panel";
  /** Створено нову розмову (перше повідомлення). */
  onThread?(id: string): void;
}) {
  const { t } = useI18n();
  const agent = useAgentUi();
  const data = useCommand<ThreadData>(
    "agent.thread.get",
    { id: threadId ?? "" },
    { skip: !threadId },
  );
  const { invoke, refresh, readOnly } = useWorkspace();
  // Відкрили розмову — прострочені питання закриваються (їхні дії відхиляються), SCREENS §23.
  useEffect(() => {
    if (!threadId || readOnly) return;
    invoke<{ expired: string[] }>("agent.question.expire", { threadId }).then(
      (r) => {
        if (r.expired.length > 0) refresh();
      },
      (e: unknown) => console.warn("workspace: could not close expired questions", e),
    );
  }, [threadId, readOnly, invoke, refresh]);
  const pendingText = threadId ? agent.pending[threadId] : undefined;
  const waiting = pendingText !== undefined;
  const messages = threadId && data.data?.thread.id === threadId ? data.data.messages : [];
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const showSent = waiting && pendingText !== "" && lastUser?.text !== pendingText;

  const scroller = useRef<HTMLElement>(null);
  /** Користувач не прокрутив угору — нові повідомлення тримають низ. */
  const stick = useRef(true);
  const onScroll = () => {
    const el = scroller.current;
    if (el) stick.current = nearBottom(el.scrollTop, el.clientHeight, el.scrollHeight);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: нова розмова — знову до низу
  useEffect(() => {
    stick.current = true;
  }, [threadId]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: тримати низ, коли додаються повідомлення
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, waiting, showSent, data.data]);

  // Нова відповідь агента — для скрінрідера (aria-live polite), без читання всієї історії.
  const announced = useRef<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  useEffect(() => {
    if (!lastAssistant) return;
    if (announced.current === null) {
      announced.current = lastAssistant.id;
      return;
    }
    if (announced.current === lastAssistant.id) return;
    announced.current = lastAssistant.id;
    const err = errorOf(lastAssistant);
    setAnnounce(
      err
        ? t("agent.liveError", { text: err.label })
        : t("agent.live", { text: lastAssistant.text.slice(0, 400) }),
    );
  }, [lastAssistant, t]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: інша розмова — інша історія оголошень
  useEffect(() => {
    announced.current = null;
  }, [threadId]);

  const empty = !threadId || (data.status === "ready" && messages.length === 0 && !waiting);
  let body: ReactNode;
  if (threadId && data.status === "error") {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl bg-surface p-4">
        <p className="t-title">{t("agent.loadError")}</p>
        <p className="t-body text-on-surface-variant">{t("agent.notFound")}</p>
        <button
          type="button"
          onClick={data.retry}
          className="t-label h-10 rounded-full bg-surface-high px-4 touch:h-11"
        >
          {t("common.retry")}
        </button>
      </div>
    );
  } else if (threadId && !data.data && !waiting) {
    body = (
      <div className="flex flex-col gap-4 py-4" aria-busy>
        <div className="ml-auto h-11 w-2/3 animate-pulse rounded-2xl bg-surface-high" />
        <div className="h-20 w-5/6 animate-pulse rounded-2xl bg-surface" />
      </div>
    );
  } else if (empty) {
    body = <Starters threadId={threadId} onThread={onThread} />;
  } else {
    body = (
      <Messages
        threadId={threadId as string}
        messages={messages}
        proposals={data.data?.proposals ?? []}
        questions={data.data?.questions ?? []}
        waiting={waiting}
        sent={showSent ? (pendingText ?? null) : null}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section
        ref={scroller}
        onScroll={onScroll}
        aria-label={t("agent.messages")}
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-y-auto pt-4",
          variant === "panel" ? "px-4" : "px-4 expanded:px-6",
        )}
      >
        {body}
      </section>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <Composer threadId={threadId} variant={variant} disabled={waiting} onThread={onThread} />
    </div>
  );
}

function Starters({
  threadId,
  onThread,
}: {
  threadId: string | null;
  onThread?: (id: string) => void;
}) {
  const { t } = useI18n();
  const agent = useAgentUi();
  const { readOnly } = useWorkspace();
  const starters = [
    { icon: "auto_fix_high", text: t("agent.starter.plan"), plan: true },
    { icon: "search", text: t("agent.starter.notes") },
    { icon: "add_task", text: t("agent.starter.tasks") },
    { icon: "bar_chart", text: t("agent.starter.review") },
  ];
  return (
    <div className="flex flex-1 flex-col justify-end gap-4 pb-4">
      <div className="flex flex-col items-start gap-2">
        <AgentMark />
        <p className="t-headline">{t("agent.empty.title")}</p>
        <p className="t-body max-w-md text-on-surface-variant">{t("agent.empty.text")}</p>
      </div>
      <ul className="flex flex-col gap-2">
        {starters.map((s) => (
          <li key={s.text}>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => {
                if (s.plan && !threadId) {
                  void agent.planDay();
                  return;
                }
                void agent.send({
                  threadId,
                  text: s.text,
                  context: agent.routeChips,
                  onThread: (id) => {
                    agent.setThreadId(id);
                    onThread?.(id);
                  },
                });
              }}
              className="t-label flex min-h-11 w-full items-center gap-3 rounded-xl bg-surface px-4 py-2.5 text-left transition-state hover:bg-surface-high disabled:opacity-50"
            >
              <Icon name={s.icon} size={18} className="text-accent" />
              {s.text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const dayOf = (ms: number) => localDateOf(ms, deviceTimeZone());

function Messages({
  threadId,
  messages,
  proposals,
  questions,
  waiting,
  sent,
}: {
  threadId: string;
  messages: Message[];
  proposals: ProposalView[];
  questions: QuestionView[];
  waiting: boolean;
  sent: string | null;
}) {
  const { t, locale } = useI18n();
  const agent = useAgentUi();
  const notesList = useCommand<NoteSummary[]>("notes.list", { recursive: true });
  const find = useMemo(() => wikiIndex(notesList.data ?? []), [notesList.data]);
  const fmt = new Intl.DateTimeFormat(locale === "uk" ? "uk-UA" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const lastId = messages.at(-1)?.id;
  const rows: ReactNode[] = [];
  let day = "";
  for (const m of messages) {
    const d = dayOf(m.createdAt);
    if (d !== day) {
      day = d;
      rows.push(
        <li key={`day-${d}`} className="t-caption py-3 text-center text-on-surface-muted">
          {fmt.format(new Date(m.createdAt))}
        </li>,
      );
    }
    if (m.role === "user") {
      const via = m.answerOf && m.answerJson?.includes('"via":"notification"');
      rows.push(<UserBubble key={m.id} text={m.text} note={via ? t("question.viaShade") : null} />);
    } else if (m.role === "tool") {
      rows.push(
        <li
          key={m.id}
          className="t-caption flex items-center justify-center gap-1.5 py-1 text-on-surface-muted"
        >
          <Icon name="history" size={16} />
          <span className="min-w-0 truncate">{m.text}</span>
        </li>,
      );
    } else {
      rows.push(
        <AssistantMessage
          key={m.id}
          threadId={threadId}
          m={m}
          last={m.id === lastId && !waiting}
          proposals={proposalsOf(m, proposals)}
          questions={questions.filter((q) => q.messageId === m.id)}
          find={find}
        />,
      );
    }
  }
  // Відповідь на питання агента збережена, а хід агента не відбувся (офлайн, ліміт) — «Продовжити».
  const last = messages.at(-1);
  const answered = last?.answerOf ? questions.find((q) => q.id === last.answerOf) : undefined;
  if (answered?.origin === "agent" && !waiting && !sent) {
    rows.push(
      <li key="continue" className="flex flex-wrap items-center gap-3 pl-9">
        <span className="t-meta text-on-surface-muted">{t("question.waiting")}</span>
        <button
          type="button"
          onClick={() => void agent.retry(threadId)}
          className="t-label inline-flex h-10 items-center gap-2 rounded-full bg-surface-high px-4 transition-state hover:bg-surface-highest touch:h-11"
        >
          <Icon name="play_arrow" size={18} />
          {t("question.continue")}
        </button>
      </li>,
    );
  }
  if (sent) rows.push(<UserBubble key="sent" text={sent} />);
  if (waiting) rows.push(<Typing key="typing" />);
  return <ol className="flex flex-col gap-3 pb-4">{rows}</ol>;
}

function UserBubble({ text, note }: { text: string; note?: string | null }) {
  return (
    <li className="flex flex-col items-end gap-1">
      <p className="t-body max-w-[85%] rounded-2xl rounded-br-md bg-surface-high px-4 py-2.5 break-words whitespace-pre-wrap">
        {text}
      </p>
      {note && <span className="t-caption text-on-surface-muted">{note}</span>}
    </li>
  );
}

function Typing() {
  const { t } = useI18n();
  return (
    <li className="flex items-center gap-3" aria-busy>
      <AgentMark small />
      <span className="flex items-center gap-1" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <i key={i} className="typing-dot size-1.5 rounded-full bg-on-surface-variant" />
        ))}
      </span>
      <span className="t-meta text-on-surface-muted">{t("agent.typing")}</span>
      <span className="sr-only">{t("agent.noCancel")}</span>
    </li>
  );
}

interface TraceRow {
  icon: string;
  label: string;
  refs: TraceRef[];
}
/** Скільки чипів-посилань під рядком активності; решта — «ще N». */
const MAX_REFS = 4;

const TRACE_ICON: Record<ToolTrace["status"], string> = {
  done: "check",
  proposed: "diamond",
  error: "error",
  refused: "block",
};

function AssistantMessage({
  threadId,
  m,
  last,
  proposals,
  questions,
  find,
}: {
  threadId: string;
  m: Message;
  last: boolean;
  proposals: ProposalView[];
  questions: QuestionView[];
  find: (target: string) => string[];
}) {
  const { t } = useI18n();
  const notes = useNotesActions();
  const tasks = useTaskActions();
  const handlers = useMemo<MarkdownHandlers>(
    () => ({
      linkState: (target) => {
        const n = find(target).length;
        return n === 0 ? "broken" : n === 1 ? "ok" : "ambiguous";
      },
      onWiki: (target) => {
        const paths = find(target);
        if (paths[0]) notes.openNote(paths[0]);
        else notes.newNote(INBOX_FOLDER, target.replace(/^.*\//, ""));
      },
      onTag: (tag) => notes.search({ tag }),
      labels: {
        ambiguous: t("notes.linkAmbiguous"),
        broken: t("notes.linkBroken"),
        tag: t("notes.tagSearch"),
        external: t("notes.externalLink"),
        done: t("notes.checkDone"),
        todo: t("notes.checkTodo"),
      },
    }),
    [find, notes, t],
  );
  const err = errorOf(m);
  // Рядки «Запропонував …» зливаються в один: самі зміни — у картці пропозиції нижче.
  const proposed = m.trace.filter((x) => x.kind === "tool" && x.status === "proposed").length;
  const rows: TraceRow[] = [];
  for (const x of m.trace) {
    if (x.kind === "error") continue;
    if (x.kind === "tool" && x.status === "proposed") {
      if (!rows.some((r) => r.icon === "diamond")) {
        rows.push({ icon: "diamond", label: t("agent.trace.proposed", { n: proposed }), refs: [] });
      }
      continue;
    }
    rows.push({
      icon: x.kind === "limit" ? "pan_tool" : TRACE_ICON[x.status],
      label: x.label,
      refs: x.kind === "tool" ? (x.refs ?? []) : [],
    });
  }
  return (
    <li className="flex flex-col gap-2.5">
      {rows.length > 0 && (
        <ul aria-label={t("agent.activity")} className="flex flex-col gap-1.5 pl-9">
          {rows.map((x, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: рядки активності незмінні після запису
            <li key={i} className="flex flex-col gap-1.5">
              <span className="t-meta flex items-center gap-2 text-on-surface-muted">
                <Icon
                  name={x.icon}
                  size={16}
                  className={x.icon === "diamond" ? "shrink-0 text-accent" : "shrink-0"}
                />
                <span className="min-w-0">{x.label}</span>
              </span>
              {x.refs.length > 0 && (
                <span className="flex flex-wrap items-center gap-1.5 pl-6">
                  {x.refs.slice(0, MAX_REFS).map((r) => (
                    <button
                      key={`${r.kind}:${r.ref}`}
                      type="button"
                      onClick={() => {
                        if (r.kind === "note") notes.openNote(r.ref);
                        else if (r.kind === "task") tasks.open(r.ref);
                        else go({ tab: "projects", projectId: r.ref });
                      }}
                      className="t-caption inline-flex h-7 max-w-56 items-center gap-1 rounded-full bg-surface-high px-2.5 text-on-surface-variant transition-state hover:text-on-surface touch:h-11"
                    >
                      <Icon
                        name={
                          r.kind === "note"
                            ? "description"
                            : r.kind === "task"
                              ? "task_alt"
                              : "folder"
                        }
                        size={16}
                      />
                      <span className="truncate">{r.title}</span>
                    </button>
                  ))}
                  {x.refs.length > MAX_REFS && (
                    <span className="t-caption text-on-surface-muted">
                      {t("agent.trace.more", { n: x.refs.length - MAX_REFS })}
                    </span>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {err ? (
        <ErrorReply
          threadId={threadId}
          code={err.code}
          label={err.label}
          retryAt={err.retryAt}
          switchTo={err.switchTo}
          model={err.model}
          last={last}
        />
      ) : (
        m.text && (
          <div className="flex gap-3">
            <span className="pt-0.5">
              <AgentMark small />
            </span>
            <div className="min-w-0 flex-1">
              <Markdown source={m.text} handlers={handlers} />
            </div>
          </div>
        )
      )}
      {proposals.length > 0 && <ProposalCard proposals={proposals} />}
      {questions.map((q) => (
        <QuestionCard key={q.id} question={q} threadId={threadId} />
      ))}
      {!err && m.text && <ReplyActions text={m.text} />}
    </li>
  );
}

function ErrorReply({
  threadId,
  code,
  label,
  retryAt,
  switchTo,
  model,
  last,
}: {
  threadId: string;
  code: string;
  label: string;
  retryAt?: string;
  /** Квоту вичерпано — безкоштовна модель, на яку можна перевести розмову (W8a). */
  switchTo?: { ref: string; label: string } | undefined;
  /** Модель, що не відповіла: ключ Groq — на екрані «Модель агента», Gemini — у налаштуваннях. */
  model?: string | undefined;
  last: boolean;
}) {
  const { t, locale } = useI18n();
  const agent = useAgentUi();
  const { mutate } = useWorkspace();
  const [switching, setSwitching] = useState(false);
  /** «Перемкнути на …»: перевизначення моделі розмови й повтор останнього повідомлення. */
  const switchModel = async () => {
    if (!switchTo) return;
    setSwitching(true);
    try {
      await mutate("agent.thread.set-model", { threadId, model: switchTo.ref });
      agent.notice(t("agent.model.changed", { model: switchTo.label }));
      await agent.retry(threadId);
    } catch (e) {
      agent.notice(t("models.saveFailed", { message: errorMessage(e) }));
    } finally {
      setSwitching(false);
    }
  };
  const at = code === "quota" ? clockOf(retryAt, locale) : null;
  const keyProblem = code === "missing_key" || code === "invalid_key";
  return (
    <div role="alert" className="ml-9 flex flex-col items-start gap-2.5 rounded-2xl bg-surface p-4">
      <p className="t-body flex items-start gap-2">
        <Icon
          name={
            code === "quota"
              ? "hourglass_top"
              : code === "network"
                ? "cloud_off"
                : keyProblem
                  ? "key_off"
                  : "error"
          }
          size={20}
          className="shrink-0 text-on-surface-muted"
        />
        <span>{label}</span>
      </p>
      {/* Текст квоти з модуля вже має час («продовжимо о 17:00»); інакше — окремим рядком. */}
      {at && !label.includes(at) && (
        <p className="t-meta text-on-surface-muted">{t("agent.error.quotaAt", { time: at })}</p>
      )}
      {last && switchTo && code === "quota" && (
        <p className="t-meta text-on-surface-variant">
          {t("agent.error.switchHint", { model: switchTo.label })}
        </p>
      )}
      {last && (
        <div className="flex flex-wrap gap-2">
          {switchTo && code === "quota" && (
            <button
              type="button"
              disabled={switching}
              onClick={() => void switchModel()}
              className="t-label inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 font-semibold text-on-accent transition-state hover:brightness-110 disabled:opacity-50 touch:h-11"
            >
              <Icon name="swap_horiz" size={18} />
              {t("agent.error.switchTo", { model: switchTo.label })}
            </button>
          )}
          <button
            type="button"
            onClick={() => void agent.retry(threadId)}
            className="t-label inline-flex h-10 items-center gap-2 rounded-full bg-surface-high px-4 transition-state hover:bg-surface-highest touch:h-11"
          >
            <Icon name="refresh" size={18} />
            {t("agent.error.retry")}
          </button>
          {keyProblem && (
            <button
              type="button"
              onClick={model?.startsWith("groq:") ? agent.openModels : agent.openSettings}
              className="t-label inline-flex h-10 items-center gap-2 rounded-full border border-outline-variant px-4 transition-state hover:bg-surface-high touch:h-11"
            >
              <Icon name="settings" size={18} />
              {t("agent.error.settings")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ReplyActions({ text }: { text: string }) {
  const { t } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const notes = useNotesActions();
  const save = async () => {
    try {
      const n = await mutate<NoteSummary>("notes.create", {
        folder: INBOX_FOLDER,
        title: noteTitleFrom(text, t("agent.title")),
        body: text,
      });
      agent.notice(t("agent.noteSaved", { title: n.title }), {
        label: t("agent.open"),
        run: () => notes.openNote(n.path),
      });
    } catch (e) {
      console.error("workspace: saving the reply as a note failed", e);
      agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      agent.notice(t("agent.copied"));
    } catch {
      agent.notice(t("agent.copyFailed"));
    }
  };
  const cls =
    "t-meta inline-flex h-8 items-center gap-1.5 rounded-full border border-outline-variant px-3 text-on-surface-variant transition-state hover:bg-surface-high hover:text-on-surface disabled:opacity-50 touch:h-11";
  return (
    <div className="flex flex-wrap gap-2 pl-9">
      <button type="button" className={cls} disabled={readOnly} onClick={save}>
        <Icon name="note_add" size={16} />
        {t("agent.saveNote")}
      </button>
      <button type="button" className={cls} onClick={copy}>
        <Icon name="content_copy" size={16} />
        {t("agent.copy")}
      </button>
    </div>
  );
}

const chipKey = (c: ContextChip) => `${c.kind}:${c.ref}`;
const CHIP_ICON: Record<ContextChip["kind"], string> = {
  today: "event_available",
  project: "folder",
  note: "description",
  app: "apps",
};

/**
 * Поле вводу: чипи контексту (знімаються), текст (Enter — надіслати, Shift+Enter — новий рядок),
 * надіслати, і дії користувача без моделі — «Як нотатку» (notes.create у «Вхідні») та
 * «Як задачу» (ws.task.quick).
 */
function Composer({
  threadId,
  variant,
  disabled,
  onThread,
}: {
  threadId: string | null;
  variant: "page" | "panel";
  disabled: boolean;
  onThread?: (id: string) => void;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const notes = useNotesActions();
  const tasks = useTaskActions();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const routeKey = agent.routeChips.map(chipKey).join("|");
  const [removed, setRemoved] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const removedIds = removed.key === routeKey ? removed.ids : [];
  const chips = agent.routeChips.filter((c) => !removedIds.includes(chipKey(c)));
  const value = text.trim();
  const blocked = readOnly || busy;

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!value || disabled || blocked) return;
    setText("");
    void agent.send({
      threadId,
      text: value,
      context: chips,
      onThread: (id) => {
        agent.setThreadId(id);
        onThread?.(id);
      },
    });
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };
  const capture = async (kind: "note" | "task") => {
    if (!value || blocked) return;
    setBusy(true);
    try {
      if (kind === "note") {
        const n = await mutate<NoteSummary>("notes.create", {
          folder: INBOX_FOLDER,
          title: noteTitleFrom(value, t("inbox")),
          body: value,
        });
        agent.notice(t("agent.noteSaved", { title: n.title }), {
          label: t("agent.open"),
          run: () => notes.openNote(n.path),
        });
      } else {
        const r = await mutate<{ task: TaskView }>("ws.task.quick", { text: value });
        agent.notice(t("agent.taskSaved", { title: r.task.title }), {
          label: t("agent.open"),
          run: () => tasks.open(r.task.id),
        });
      }
      setText("");
    } catch (err) {
      console.error(`workspace: quick ${kind} from the agent input failed`, err);
      agent.notice(err instanceof ReadOnlyError ? t("readonly.error") : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const phone = layout === "compact";
  const quick =
    "t-meta inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-high px-3 text-on-surface-variant transition-state hover:text-on-surface disabled:opacity-40 touch:h-11";
  return (
    <form
      onSubmit={submit}
      className={cn(
        "flex shrink-0 flex-col gap-2 border-t border-outline-variant bg-bg px-4 pt-2.5 pb-3",
        variant === "page" && !phone && "pb-[calc(var(--s-3)+var(--safe-bottom))] expanded:px-6",
      )}
    >
      <div className="flex items-center gap-2">
        <ul
          aria-label={t("agent.chips")}
          className="fade-x-end -mx-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-1"
        >
          {chips.map((c) => (
            <li key={chipKey(c)} className="shrink-0">
              <button
                type="button"
                aria-label={t("agent.chipRemove", { title: c.title ?? c.ref })}
                title={t("agent.chipRemove", { title: c.title ?? c.ref })}
                onClick={() => setRemoved({ key: routeKey, ids: [...removedIds, chipKey(c)] })}
                className="t-caption inline-flex h-8 items-center gap-1 rounded-full bg-surface-high pr-2 pl-2.5 text-on-surface-variant transition-state hover:bg-surface-highest hover:text-on-surface touch:h-11"
              >
                <Icon name={CHIP_ICON[c.kind]} size={16} />
                <span className="max-w-40 truncate">{c.title}</span>
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className={quick}
          disabled={!value || blocked}
          title={t("agent.asNoteHint")}
          onClick={() => void capture("note")}
        >
          <Icon name="note_add" size={16} />
          {t("agent.asNote")}
        </button>
        <button
          type="button"
          className={quick}
          disabled={!value || blocked}
          title={t("agent.asTaskHint")}
          onClick={() => void capture("task")}
        >
          <Icon name="add_task" size={16} />
          {t("agent.asTask")}
        </button>
      </div>
      <div className="flex items-end gap-2 rounded-3xl bg-surface py-1.5 pr-1.5 pl-4">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          rows={1}
          aria-label={t("agent.inputLabel")}
          title={layout === "expanded" ? t("agent.inputHint") : undefined}
          placeholder={t("agent.input")}
          disabled={readOnly}
          // biome-ignore lint/a11y/noAutofocus: на ПК фокус одразу в полі (картка); на дотик клавіатура не вискакує
          autoFocus={layout === "expanded"}
          className="t-body max-h-40 min-h-9 flex-1 resize-none self-center bg-transparent py-1.5 outline-none [field-sizing:content] placeholder:text-on-surface-muted"
        />
        <button
          type="submit"
          aria-label={t("agent.send")}
          title={t("agent.send")}
          disabled={!value || disabled || blocked}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-state hover:brightness-110 disabled:bg-surface-high disabled:text-on-surface-muted touch:size-11"
        >
          <Icon name="send" size={20} />
        </button>
      </div>
    </form>
  );
}
