import type {
  ContextChip,
  EveningTrace,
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
  useCallback,
  useEffect,
  useId,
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
import { INBOX_FOLDER, useNotesActions } from "../../shared/notes";
import { LiveSpark, SparkGlyph, useSpark } from "../../shared/Spark";
import { useCurrentAgent, useTeam } from "../../shared/team";
import { useTaskActions } from "../../shared/ui";
import { Markdown, type MarkdownHandlers } from "../notes/Markdown";
import { EveningCard } from "./EveningCard";
import { ProposalCard } from "./ProposalCard";
import { QuestionCard } from "./QuestionCard";
import { TeamRow } from "./TeamRow";
import { useSuggestions } from "./useSuggestions";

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
 * `page` — вкладка «Агент»: Іскра на весь екран, у розмові — біля останньої відповіді;
 * `panel` — права панель ПК: Іскра завжди зверху, розмова під нею.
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
  /** Розмову щойно відкрито: картки ще довантажуються й зсувають місце, доки не торкнулись. */
  const settling = useRef(true);
  const settled = () => {
    settling.current = false;
  };
  const place = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    // Вечірній план читають від повідомлення Іскри, а не від кнопок під довгою карткою.
    const start = el.querySelector("[data-start]");
    if (!start) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    const top = start.getBoundingClientRect().top - el.getBoundingClientRect().top;
    el.scrollTop += top - Number.parseFloat(getComputedStyle(el).paddingTop);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: нова розмова — знову до низу
  useLayoutEffect(() => {
    stick.current = true;
    settling.current = true;
  }, [threadId]);
  // Своє повідомлення видно завжди, хоч би де була прокрутка.
  useLayoutEffect(() => {
    if (waiting) stick.current = true;
  }, [waiting]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: тримати низ, коли додаються повідомлення
  useLayoutEffect(() => {
    if (stick.current) place();
  }, [messages.length, waiting, showSent, data.data]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: вміст змінюється разом із розмовою
  useEffect(() => {
    const content = scroller.current?.firstElementChild;
    if (!content) return;
    const o = new ResizeObserver(() => {
      if (settling.current) place();
    });
    o.observe(content);
    return () => o.disconnect();
  }, [threadId, messages.length > 0, place]);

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
    body = <Starters threadId={threadId} variant={variant} onThread={onThread} />;
  } else {
    body = (
      <Messages
        threadId={threadId as string}
        messages={messages}
        proposals={data.data?.proposals ?? []}
        questions={data.data?.questions ?? []}
        variant={variant}
        waiting={waiting}
        sent={showSent ? (pendingText ?? null) : null}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {variant === "panel" && (
        <div className="flex shrink-0 justify-center pt-4 pb-5">
          <LiveSpark size="dock" />
        </div>
      )}
      <section
        ref={scroller}
        onScroll={onScroll}
        onPointerDown={settled}
        onWheel={settled}
        onKeyDown={settled}
        aria-label={t("agent.messages")}
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-y-auto",
          variant === "panel" ? "chat-fade px-4 pt-4" : "chat-under-header px-4 expanded:px-6",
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
  variant,
  onThread,
}: {
  threadId: string | null;
  variant: "page" | "panel";
  onThread?: (id: string) => void;
}) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const agent = useAgentUi();
  const { setSaySlot } = useSpark();
  const { readOnly } = useWorkspace();
  const who = useCurrentAgent(threadId);
  const hasTeam = useTeam().length > 0;
  const suggestions = useSuggestions();
  const title = (
    <div className="text-center">
      <p className={variant === "page" ? "t-stage" : "t-headline"}>
        {who.profile ? who.profile.name : t("agent.empty.title")}
      </p>
      {/* З командою на телефоні пояснення зайве: місце потрібне ряду агентів. */}
      {(who.profile || !hasTeam) && (
        <p className="t-body mx-auto mt-2 max-w-72 text-on-surface-variant">
          {who.profile ? who.profile.role : t("agent.empty.text")}
        </p>
      )}
      {!threadId && <TeamRow />}
    </div>
  );
  const list = (
    <ul className="flex flex-col">
      {suggestions.items.slice(0, layout === "compact-landscape" ? 4 : 5).map((s) => (
        <li key={s.id}>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              suggestions.used(s.id);
              if (s.action === "plan" && !threadId) {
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
            className="t-task -mx-3 flex min-h-12 w-[calc(100%+var(--s-6))] items-center gap-3.5 rounded-xl px-3 py-2 text-left transition-state hover:bg-surface-high disabled:opacity-50"
          >
            <Icon
              name={s.action === "plan" ? "auto_fix_high" : "arrow_outward"}
              size={20}
              className="shrink-0 text-accent"
            />
            <span className="min-w-0 flex-1">{s.text}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  if (variant === "panel") {
    // Порада з екрана (Say) стає на місце «Чим допомогти?».
    return (
      <div className="flex flex-1 flex-col gap-6 pb-4">
        <div ref={setSaySlot} className="peer px-4 text-center" />
        <div className="peer-[:not(:empty)]:hidden">{title}</div>
        <div className="mt-auto">{list}</div>
      </div>
    );
  }
  if (layout === "compact-landscape") {
    return (
      <div className="m-auto grid w-full grid-cols-2 items-center gap-8 pb-4">
        <div className="flex flex-col items-center gap-5">
          <LiveSpark size="stage" />
          {title}
        </div>
        {list}
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 pb-2">
      <div className="flex min-h-40 flex-1 items-center justify-center py-4">
        <LiveSpark size="stage" />
      </div>
      {title}
      {list}
    </div>
  );
}

const eveningOf = (m: Message) => m.trace.find((x): x is EveningTrace => x.kind === "evening");

const dayOf = (ms: number) => localDateOf(ms, deviceTimeZone());

function Messages({
  threadId,
  messages,
  proposals,
  questions,
  variant,
  waiting,
  sent,
}: {
  threadId: string;
  messages: Message[];
  proposals: ProposalView[];
  questions: QuestionView[];
  variant: "page" | "panel";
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
  // Вечори, за які план уже складено (позначка — рядок-подія під карткою).
  const planned = new Set(
    messages.flatMap((m) => {
      const e = eveningOf(m);
      return e?.done ? [e.date] : [];
    }),
  );
  // Розмова закінчується вечірнім планом (рядки-події не рахуються) — читати її з повідомлення.
  const end = waiting || sent ? undefined : messages.findLast((m) => m.role !== "tool");
  const startId = end && eveningOf(end) ? end.id : null;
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
          spark={variant === "page" && m.id === lastId && !waiting && !sent}
          proposals={proposalsOf(m, proposals)}
          questions={questions.filter((q) => q.messageId === m.id)}
          find={find}
          planned={planned}
          start={m.id === startId}
        />,
      );
    }
  }
  // Відповідь на питання агента збережена, а хід агента не відбувся (офлайн, ліміт) — «Продовжити».
  const last = messages.at(-1);
  const answered = last?.answerOf ? questions.find((q) => q.id === last.answerOf) : undefined;
  if (answered?.origin === "agent" && !waiting && !sent) {
    rows.push(
      <li key="continue" className="flex flex-wrap items-center gap-3">
        {variant === "page" && <LiveSpark size="reply" />}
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
  if (waiting) rows.push(<Typing key="typing" spark={variant === "page"} />);
  return <ol className="flex flex-col gap-4.5 pb-4">{rows}</ol>;
}

function UserBubble({ text, note }: { text: string; note?: string | null }) {
  return (
    <li className="flex flex-col items-end gap-1">
      <p className="t-task max-w-[85%] rounded-2xl rounded-br-md bg-surface-high px-4 py-2.5 font-normal break-words whitespace-pre-wrap">
        {text}
      </p>
      {note && <span className="t-caption text-on-surface-muted">{note}</span>}
    </li>
  );
}

function Typing({ spark }: { spark: boolean }) {
  const { t } = useI18n();
  return (
    <li className={cn("flex min-h-14 items-center gap-3.5", !spark && "justify-center")} aria-busy>
      {spark && <LiveSpark size="reply" />}
      <span className="t-say">{t("agent.typing")}</span>
      <span className="sr-only">{t("agent.noCancel")}</span>
    </li>
  );
}

interface TraceRow {
  /** `null` — пропозиція: силует Іскри. */
  icon: string | null;
  label: string;
  refs: TraceRef[];
}
/** Коротка відповідь стоїть поруч з Іскрою, довга або зі списком — під нею на всю ширину. */
const besideSpark = (text: string) => text.length <= 240 && !/\n\s*([-*#|>]|\d+\.)/.test(text);

/** Скільки чипів-посилань у розгорнутому рядку активності; решта — «ще N». */
const MAX_REFS = 12;

const TRACE_ICON: Record<ToolTrace["status"], string> = {
  done: "check",
  proposed: "check",
  error: "error",
  refused: "block",
};

/** «Переглянув 7 проєктів» — один рядок; самі посилання розгортаються натиском. */
function ActivityRow({ row }: { row: TraceRow }) {
  const { t } = useI18n();
  const notes = useNotesActions();
  const tasks = useTaskActions();
  const id = useId();
  const [open, setOpen] = useState(false);
  const icon = row.icon ? (
    <Icon name={row.icon} size={16} className="shrink-0" />
  ) : (
    <SparkGlyph size={16} className="text-accent" />
  );
  const line = "t-label flex items-center gap-2 text-left font-normal text-on-surface-muted";
  if (row.refs.length === 0) {
    return (
      <li className={line}>
        {icon}
        <span className="min-w-0">{row.label}</span>
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={cn(line, "self-start transition-state hover:text-on-surface touch:min-h-11")}
      >
        {icon}
        <span className="min-w-0">{row.label}</span>
        <Icon name={open ? "expand_less" : "expand_more"} size={18} className="shrink-0" />
      </button>
      {open && (
        <span id={id} className="flex flex-wrap items-center gap-1.5 pl-6">
          {row.refs.slice(0, MAX_REFS).map((r) => (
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
                name={r.kind === "note" ? "description" : r.kind === "task" ? "task_alt" : "folder"}
                size={16}
              />
              <span className="truncate">{r.title}</span>
            </button>
          ))}
          {row.refs.length > MAX_REFS && (
            <span className="t-caption text-on-surface-muted">
              {t("agent.trace.more", { n: row.refs.length - MAX_REFS })}
            </span>
          )}
        </span>
      )}
    </li>
  );
}

function AssistantMessage({
  threadId,
  m,
  last,
  spark,
  proposals,
  questions,
  find,
  planned,
  start,
}: {
  threadId: string;
  m: Message;
  last: boolean;
  /** Жива Іскра стоїть біля цієї відповіді (остання на вкладці «Агент»). */
  spark: boolean;
  proposals: ProposalView[];
  questions: QuestionView[];
  find: (target: string) => string[];
  planned: ReadonlySet<string>;
  /** Розмову відкривають із цього повідомлення, а не з низу. */
  start: boolean;
}) {
  const { t } = useI18n();
  const notes = useNotesActions();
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
  const evening = eveningOf(m);
  // Рядки «Запропонував …» зливаються в один: самі зміни — у картці пропозиції нижче.
  const proposed = m.trace.filter((x) => x.kind === "tool" && x.status === "proposed").length;
  const rows: TraceRow[] = [];
  for (const x of m.trace) {
    if (x.kind === "error" || x.kind === "evening") continue;
    if (x.kind === "tool" && x.status === "proposed") {
      if (!rows.some((r) => r.icon === null)) {
        rows.push({ icon: null, label: t("agent.trace.proposed", { n: proposed }), refs: [] });
      }
      continue;
    }
    rows.push({
      icon: x.kind === "limit" ? "pan_tool" : TRACE_ICON[x.status],
      label: x.label,
      refs: x.kind === "tool" ? (x.refs ?? []) : [],
    });
  }
  const activity = rows.length > 0 && (
    <ul aria-label={t("agent.activity")} className="flex flex-col gap-1.5">
      {rows.map((x, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: рядки активності незмінні після запису
        <ActivityRow key={i} row={x} />
      ))}
    </ul>
  );
  const reply = err ? (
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
    m.text && <Markdown source={m.text} handlers={handlers} />
  );
  const beside = spark && (err !== null || besideSpark(m.text));
  return (
    <li data-start={start || undefined} className="flex flex-col gap-3">
      {/* Коротка відповідь — поруч з Іскрою (кроки агента над нею), довга — під нею. */}
      {beside && activity}
      {spark ? (
        <div className="flex items-center gap-3.5">
          <LiveSpark size="reply" />
          <div className="min-w-0 flex-1">{beside ? reply : activity}</div>
        </div>
      ) : (
        activity
      )}
      {!beside && reply}
      {proposals.length > 0 && <ProposalCard proposals={proposals} />}
      {questions.map((q) => (
        <QuestionCard key={q.id} question={q} threadId={threadId} />
      ))}
      {evening && (
        <EveningCard threadId={threadId} date={evening.date} done={planned.has(evening.date)} />
      )}
      {!err && !evening && m.text && <ReplyActions text={m.text} />}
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
    <div role="alert" className="flex flex-col items-start gap-2.5">
      <p className="t-task">{label}</p>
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
    <div className="flex flex-wrap gap-2">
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
/**
 * Поле вводу: чипи контексту (знімаються), текст (Enter — надіслати, Shift+Enter — новий рядок),
 * надіслати, і, щойно є текст, дії без моделі — «Як нотатку» (notes.create у «Вхідні») та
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
  const [focused, setFocused] = useState(false);
  const { setListening } = useSpark();
  const routeKey = agent.routeChips.map(chipKey).join("|");
  const [removed, setRemoved] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const removedIds = removed.key === routeKey ? removed.ids : [];
  const chips = agent.routeChips.filter((c) => !removedIds.includes(chipKey(c)));
  const value = text.trim();
  const blocked = readOnly || busy;
  // Іскра слухає, поки ти пишеш; на ПК поле у фокусі завжди, тож там — лише коли є текст.
  const listening = value !== "" || (focused && layout !== "expanded");
  useEffect(() => {
    setListening(listening);
    return () => setListening(false);
  }, [listening, setListening]);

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
    "t-label inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-surface-high px-3.5 text-on-surface-variant transition-state hover:text-on-surface disabled:opacity-40 touch:h-11";
  // Довший текст — на всю ширину поля, контекст над ним.
  const wide = value.length > 24 || text.includes("\n");
  return (
    <form
      onSubmit={submit}
      className={cn(
        "flex shrink-0 flex-col gap-2 px-3.5 pt-2",
        phone
          ? "pb-(--ws-spark-rise)"
          : variant === "page"
            ? "pb-[calc(var(--s-3)+var(--safe-bottom))]"
            : "pb-4",
      )}
    >
      {value && (
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className={quick}
            disabled={blocked}
            title={t("agent.asNoteHint")}
            onClick={() => void capture("note")}
          >
            <Icon name="note_add" size={16} />
            {t("agent.asNote")}
          </button>
          <button
            type="button"
            className={quick}
            disabled={blocked}
            title={t("agent.asTaskHint")}
            onClick={() => void capture("task")}
          >
            <Icon name="add_task" size={16} />
            {t("agent.asTask")}
          </button>
        </div>
      )}
      <div className="flex items-end gap-2 rounded-[28px] border border-outline-variant bg-surface p-1.25 pl-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
          {chips.length > 0 && (
            <ul aria-label={t("agent.chips")} className="flex max-w-full min-w-0 flex-wrap gap-1.5">
              {chips.map((c) => (
                <li key={chipKey(c)} className="min-w-0">
                  <button
                    type="button"
                    aria-label={t("agent.chipRemove", { title: c.title ?? c.ref })}
                    title={t("agent.chipRemove", { title: c.title ?? c.ref })}
                    onClick={() => setRemoved({ key: routeKey, ids: [...removedIds, chipKey(c)] })}
                    className="t-label flex h-9 max-w-full items-center gap-1 rounded-full bg-surface-high pr-2 pl-3 font-normal text-on-surface-variant transition-state hover:bg-surface-highest hover:text-on-surface touch:h-11"
                  >
                    <span className="max-w-32 truncate">{c.title}</span>
                    <Icon name="close" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            rows={1}
            aria-label={t("agent.inputLabel")}
            title={layout === "expanded" ? t("agent.inputHint") : undefined}
            placeholder={t(phone && chips.length > 0 ? "agent.inputShort" : "agent.input")}
            disabled={readOnly}
            // biome-ignore lint/a11y/noAutofocus: на ПК фокус одразу в полі (картка); на дотик клавіатура не вискакує
            autoFocus={layout === "expanded"}
            className={cn(
              "t-task max-h-40 min-h-11 min-w-0 grow resize-none bg-transparent px-2 py-2.5 font-normal outline-none [field-sizing:content] placeholder:text-on-surface-muted",
              wide ? "basis-full" : "basis-32",
            )}
          />
        </div>
        <button
          type="submit"
          aria-label={t("agent.send")}
          title={t("agent.send")}
          disabled={!value || disabled || blocked}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-state hover:brightness-110 disabled:bg-surface-high disabled:text-on-surface-muted"
        >
          <Icon name="send" size={20} filled />
        </button>
      </div>
    </form>
  );
}
