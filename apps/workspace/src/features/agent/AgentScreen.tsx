import type { ProposalView, Thread } from "@study/agent-module";
import { cn, IconButton, ScreenHeader, Sheet, Skeleton, useLayoutClass } from "@study/ui";
import { type ReactNode, useEffect, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi, usePendingProposals } from "../../shared/agent";
import { useCommand } from "../../shared/data";
import { SparkShape } from "../../shared/Spark";
import { useCurrentAgent } from "../../shared/team";

import { Empty, ErrorCard, SectionTitle } from "../../shared/ui";
import { AgentChat } from "./AgentChat";
import { ModelStatus } from "./ModelSettings";
import { ProposalCard } from "./ProposalCard";
import { ThreadList } from "./ThreadList";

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
        className="rounded-full"
      />
      {n > 0 && (
        <span
          aria-hidden="true"
          className="t-caption pointer-events-none absolute -top-0.5 -right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-on-surface px-1 font-bold text-bg tabular-nums"
        >
          {n}
        </span>
      )}
    </span>
  );
}

/**
 * Вкладка «Агент» (13): Іскра на весь екран, у розмові — біля останньої відповіді; на ПК — список
 * розмов ліворуч. Висота рівно на вікно (Shell), прокручуються лише повідомлення.
 */
export function AgentScreen({ threadId: routeThread }: { threadId?: string | undefined }) {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const agent = useAgentUi();
  const [threadsOpen, setThreadsOpen] = useState(false);
  const expanded = layout === "expanded";
  const { setThreadId } = agent;
  useEffect(() => {
    if (routeThread) setThreadId(routeThread);
  }, [routeThread, setThreadId]);
  const current = routeThread ?? agent.threadId;
  const who = useCurrentAgent(current);
  const select = (id: string | null) => {
    setThreadsOpen(false);
    setThreadId(id);
    go(id ? { tab: "agent", threadId: id } : { tab: "agent" }, { replace: true });
  };

  const header = (
    <header className="relative z-10 grid shrink-0 grid-cols-[minmax(--spacing(22),1fr)_minmax(0,auto)_minmax(--spacing(22),1fr)] items-center px-3 pt-[calc(var(--s-2)+var(--safe-top))] landscape:pt-[calc(var(--s-1)+var(--safe-top))]">
      <h1 className="sr-only">{t("agent.title")}</h1>
      <span className="flex">
        {expanded ? (
          <IconButton
            icon="settings"
            label={t("settings.title")}
            onClick={agent.openSettings}
            className="rounded-full"
          />
        ) : (
          <IconButton
            icon="forum"
            label={t("agent.threads")}
            onClick={() => setThreadsOpen(true)}
            className="rounded-full"
          />
        )}
        <IconButton
          icon="group"
          label={t("team.title")}
          onClick={agent.openTeam}
          className="rounded-full"
        />
      </span>
      <ModelStatus threadId={current} />
      <span className="flex justify-end">
        <IconButton
          icon="add_comment"
          label={t("agent.newThread")}
          onClick={() => select(null)}
          className="rounded-full"
        />
        <ProposalsButton />
      </span>
    </header>
  );
  const chat = (
    <AgentChat
      key={current ?? "new"}
      threadId={current}
      variant="page"
      onThread={(id) => go({ tab: "agent", threadId: id }, { replace: true })}
    />
  );
  if (expanded) {
    return (
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
        <aside className="min-h-0 overflow-y-auto border-r border-outline-variant p-4 pt-6">
          <ThreadList selected={current} onSelect={select} />
        </aside>
        <div className="agent-screen flex min-h-0 flex-col" data-agent={who.color}>
          {header}
          <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
            <SparkShape shape={who.shape}>{chat}</SparkShape>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="agent-screen flex min-h-0 flex-1 flex-col" data-agent={who.color}>
      {header}
      <SparkShape shape={who.shape}>{chat}</SparkShape>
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
        plain
      />
      <div className={cn("pb-6", layout === "compact" ? "p-4" : "p-6")}>{body}</div>
    </div>
  );
}
