import type { ProposalView, Thread } from "@study/agent-module";
import { cn, Icon, IconButton, ScreenHeader, Sheet, Skeleton, useLayoutClass } from "@study/ui";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { geminiKeyStore } from "../../shared/agentHost";
import { useCommand, useWorkspace } from "../../shared/data";
import { useTimerActions } from "../../shared/timerActions";
import { Empty, ErrorCard, SectionTitle } from "../../shared/ui";
import { AgentChat } from "./AgentChat";
import { ProposalCard } from "./ProposalCard";
import { ThreadList } from "./ThreadList";

/** Пропозиції, що чекають рішення (бейдж вкладки, «вхідні»). */
export function usePendingProposals(): number {
  const q = useCommand<ProposalView[]>("agent.proposal.list", { status: "pending" });
  return q.data?.length ?? 0;
}

/** «Gemini · безкоштовно» / «Демо-модель · без ключа» / «Немає ключа». */
export function ModelStatus({ className }: { className?: string }) {
  const { t } = useI18n();
  const { agentLlm } = useWorkspace();
  const hasKey = useSyncExternalStore(geminiKeyStore.subscribe, geminiKeyStore.has);
  const label = hasKey
    ? t("agent.model.gemini")
    : agentLlm.usesDemo
      ? t("agent.model.demo")
      : t("agent.model.noKey");
  return (
    <span
      className={cn("t-caption inline-flex items-center gap-1.5 text-on-surface-muted", className)}
    >
      <span
        aria-hidden="true"
        className={cn("size-1.5 rounded-full", hasKey ? "bg-accent" : "bg-surface-bright")}
      />
      {label}
    </span>
  );
}

/** Іконка «вхідні» з бейджем кількості пропозицій → екран «Пропозиції». */
export function ProposalsButton() {
  const { t } = useI18n();
  const n = usePendingProposals();
  const label = n > 0 ? t("agent.proposalsBadge", { n }) : t("agent.proposals");
  return (
    <span className="relative inline-flex">
      <IconButton
        icon="inbox"
        label={label}
        onClick={() => go({ tab: "agent", view: "proposals" })}
      />
      {n > 0 && (
        <span
          aria-hidden="true"
          className="t-caption pointer-events-none absolute -top-0.5 -right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-accent px-1 font-semibold text-on-accent tabular-nums"
        >
          {n}
        </span>
      )}
    </span>
  );
}

/** Вкладка «Агент» (13): розмова на всю ширину; на ПК — список розмов ліворуч. */
export function AgentScreen({ threadId: routeThread }: { threadId?: string | undefined }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const agent = useAgentUi();
  const timer = useTimerActions();
  const [threadsOpen, setThreadsOpen] = useState(false);
  const expanded = layout === "expanded";
  const { setThreadId } = agent;
  useEffect(() => {
    if (routeThread) setThreadId(routeThread);
  }, [routeThread, setThreadId]);
  const current = routeThread ?? agent.threadId;
  const select = (id: string | null) => {
    setThreadsOpen(false);
    setThreadId(id);
    go(id ? { tab: "agent", threadId: id } : { tab: "agent" }, { replace: true });
  };

  const header = (
    <ScreenHeader
      title={t("agent.title")}
      meta={<ModelStatus className="normal-case tracking-normal" />}
      actions={
        <>
          {!expanded && (
            <IconButton
              icon="forum"
              label={t("agent.threads")}
              onClick={() => setThreadsOpen(true)}
            />
          )}
          <IconButton
            icon="add_comment"
            label={t("agent.newThread")}
            onClick={() => select(null)}
          />
          <ProposalsButton />
          {expanded && (
            <IconButton icon="settings" label={t("settings.title")} onClick={agent.openSettings} />
          )}
        </>
      }
    />
  );
  const chat = (
    <AgentChat
      key={current ?? "new"}
      threadId={current}
      variant="page"
      onThread={(id) => go({ tab: "agent", threadId: id }, { replace: true })}
    />
  );
  // Висота екрана фіксована: прокручуються лише повідомлення, шапка й поле вводу на місці.
  const height =
    layout === "compact"
      ? timer.current
        ? "h-[calc(100dvh-var(--shell-bottomnav-h)-var(--ws-minibar)-var(--safe-bottom))]"
        : "h-[calc(100dvh-var(--shell-bottomnav-h)-var(--safe-bottom))]"
      : "h-dvh";
  if (expanded) {
    return (
      <div className={cn("sticky top-0 flex flex-col", height)}>
        {header}
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
          <aside className="min-h-0 overflow-y-auto border-r border-outline-variant p-4">
            <ThreadList selected={current} onSelect={select} />
          </aside>
          <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-col">{chat}</div>
        </div>
      </div>
    );
  }
  return (
    <div className={cn("sticky top-0 flex flex-col", height)}>
      {header}
      {chat}
      <Sheet
        open={threadsOpen}
        onOpenChange={setThreadsOpen}
        title={t("agent.threads")}
        closeLabel={t("common.close")}
      >
        <ThreadList selected={current} onSelect={select} />
      </Sheet>
    </div>
  );
}

/** «Пропозиції» (14): очікують — з «Підтвердити / Змінити / Відхилити»; нещодавно вирішені — приглушено. */
export function ProposalsScreen() {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const agent = useAgentUi();
  const pending = useCommand<ProposalView[]>("agent.proposal.list", { status: "pending" });
  const all = useCommand<ProposalView[]>("agent.proposal.list", { status: "all", limit: 40 });
  const threads = useCommand<Thread[]>("agent.thread.list", { limit: 200 });
  const titles = new Map(threads.data?.map((th) => [th.id, th.title]) ?? []);
  const decided = (all.data ?? []).filter((p) => p.status !== "pending").slice(0, 12);
  const grid = layout === "compact" ? "flex flex-col gap-3" : "grid grid-cols-2 items-start gap-4";
  const source = (p: ProposalView) => ({
    title: p.threadId ? (titles.get(p.threadId) ?? null) : null,
    onOpen: () => p.threadId && agent.open(p.threadId),
  });

  let body: ReactNode;
  if (pending.status === "error") {
    body = (
      <ErrorCard title={t("proposal.error")} message={pending.message} onRetry={pending.retry} />
    );
  } else if (!pending.data) {
    body = (
      <div className={grid} aria-busy>
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-2">
        <SectionTitle title={t("proposal.pending")} count={pending.data.length} className="pt-0" />
        {pending.data.length === 0 ? (
          <Empty icon="inbox" title={t("proposal.empty")} text={t("proposal.emptyText")} />
        ) : (
          <ul className={grid}>
            {pending.data.map((p) => (
              <li key={p.id}>
                <ProposalCard proposals={[p]} source={source(p)} />
              </li>
            ))}
          </ul>
        )}
        {decided.length > 0 && (
          <>
            <SectionTitle title={t("proposal.recent")} count={decided.length} />
            <ul className={cn(grid, "opacity-70")}>
              {decided.map((p) => (
                <li key={p.id}>
                  <ProposalCard proposals={[p]} source={source(p)} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      <ScreenHeader
        title={t("agent.proposals")}
        back={
          <IconButton
            icon="arrow_back"
            label={t("common.back")}
            onClick={() => go({ tab: "agent" })}
          />
        }
        actions={<Icon name="diamond" size={20} className="text-accent" />}
      />
      <div className={cn("pb-6", layout === "compact" ? "p-4" : "p-6")}>{body}</div>
    </div>
  );
}
