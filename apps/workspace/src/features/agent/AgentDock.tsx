import { IconButton } from "@study/ui";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { AgentMark } from "../../shared/ui";
import { AgentChat } from "./AgentChat";
import { ProposalsButton } from "./AgentScreen";
import { ModelStatus } from "./ModelSettings";

/**
 * Агент праворуч на ПК (D1): розгорнута панель 420px із тим самим чатом, що й вкладка, або
 * згорнута смуга 56px (знак, вхідні, «розгорнути»). Стан — `useAgentUi().dockOpen`.
 */
export function AgentDock() {
  const { t } = useI18n();
  const agent = useAgentUi();
  if (!agent.dockOpen) {
    return (
      <aside
        aria-label={t("agent.title")}
        className="sticky top-0 flex h-dvh w-(--ws-agent-strip) shrink-0 flex-col items-center gap-2 border-l border-outline-variant bg-surface-low pt-[calc(var(--s-5)+var(--safe-top))] pr-safe"
      >
        <button
          type="button"
          onClick={() => agent.setDockOpen(true)}
          aria-label={t("dock.expand")}
          title={t("dock.expand")}
          className="rounded-full p-1.5 transition-state hover:bg-surface-high"
        >
          <AgentMark />
        </button>
        <ProposalsButton />
        <IconButton
          icon="keyboard_double_arrow_left"
          label={t("dock.expand")}
          onClick={() => agent.setDockOpen(true)}
        />
        <span className="t-caption mt-2 text-on-surface-muted [writing-mode:vertical-rl]">
          {t("agent.title")}
        </span>
      </aside>
    );
  }
  return (
    <aside
      aria-label={t("agent.title")}
      className="sticky top-0 flex h-dvh w-(--ws-agent-panel) shrink-0 flex-col border-l border-outline-variant bg-bg pr-safe"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-outline-variant px-4 pt-[calc(var(--s-4)+var(--safe-top))] pb-3">
        <AgentMark />
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="t-title">{t("agent.title")}</h2>
          <ModelStatus threadId={agent.threadId} />
        </div>
        <IconButton
          icon="add_comment"
          label={t("agent.newThread")}
          onClick={() => agent.setThreadId(null)}
        />
        <ProposalsButton />
        <IconButton
          icon="open_in_full"
          label={t("dock.full")}
          onClick={() =>
            go(agent.threadId ? { tab: "agent", threadId: agent.threadId } : { tab: "agent" })
          }
        />
        <IconButton
          icon="keyboard_double_arrow_right"
          label={t("dock.collapse")}
          onClick={() => agent.setDockOpen(false)}
        />
      </header>
      <AgentChat key={agent.threadId ?? "new"} threadId={agent.threadId} variant="panel" />
    </aside>
  );
}
