import { IconButton } from "@study/ui";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { LiveSpark, SparkShape } from "../../shared/Spark";
import { useCurrentAgent } from "../../shared/team";

import { AgentChat } from "./AgentChat";
import { ProposalsButton } from "./AgentScreen";
import { ModelStatus } from "./ModelSettings";

/**
 * Агент праворуч на ПК (D1): розгорнута панель 420px — тут живе Іскра, під нею той самий чат, що й
 * на вкладці, — або згорнута смуга 56px з Іскрою внизу. Стан — `useAgentUi().dockOpen`.
 */
export function AgentDock() {
  const { t } = useI18n();
  const agent = useAgentUi();
  const who = useCurrentAgent(agent.threadId);
  if (!agent.dockOpen) {
    return (
      <aside
        aria-label={t("agent.title")}
        data-agent={who.color}
        className="sticky top-0 flex h-dvh w-(--ws-agent-strip) shrink-0 flex-col items-center gap-2 border-l border-outline-variant bg-surface-low pt-[calc(var(--s-4)+var(--safe-top))] pr-safe"
      >
        <IconButton
          icon="keyboard_double_arrow_left"
          label={t("dock.expand")}
          onClick={() => agent.setDockOpen(true)}
          className="rounded-full"
        />
        <ProposalsButton />
        <button
          type="button"
          onClick={() => agent.setDockOpen(true)}
          aria-label={t("dock.expand")}
          title={t("dock.expand")}
          className="mt-auto mb-[calc(var(--s-6)+var(--safe-bottom))] flex size-12 items-center justify-center rounded-full"
        >
          <SparkShape shape={who.shape}>
            <LiveSpark size="strip" />
          </SparkShape>
        </button>
      </aside>
    );
  }
  return (
    <aside
      aria-label={t("agent.title")}
      data-agent={who.color}
      className="sticky top-0 flex h-dvh w-(--ws-agent-panel) shrink-0 flex-col border-l border-outline-variant bg-dock pr-safe"
    >
      <header className="flex shrink-0 items-center gap-1 px-3 pt-[calc(var(--s-4)+var(--safe-top))]">
        <h2 className="sr-only">{t("agent.title")}</h2>
        <IconButton
          icon="keyboard_double_arrow_right"
          label={t("dock.collapse")}
          onClick={() => agent.setDockOpen(false)}
          className="rounded-full"
        />
        <IconButton
          icon="open_in_full"
          label={t("dock.full")}
          onClick={() =>
            go(agent.threadId ? { tab: "agent", threadId: agent.threadId } : { tab: "agent" })
          }
          className="rounded-full"
        />
        <IconButton
          icon="group"
          label={t("team.title")}
          onClick={agent.openTeam}
          className="rounded-full"
        />
        <span className="flex min-w-0 flex-1 justify-center">
          <ModelStatus threadId={agent.threadId} />
        </span>
        <IconButton
          icon="add_comment"
          label={t("agent.newThread")}
          onClick={() => agent.setThreadId(null)}
          className="rounded-full"
        />
        <ProposalsButton />
      </header>
      <SparkShape shape={who.shape}>
        <AgentChat key={agent.threadId ?? "new"} threadId={agent.threadId} variant="panel" />
      </SparkShape>
    </aside>
  );
}
