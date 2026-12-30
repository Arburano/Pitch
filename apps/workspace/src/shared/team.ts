import type { Thread } from "@study/agent-module";
import type { AgentProfile } from "@study/workspace-module";
import { useAgentUi } from "./agent";
import { useCommand } from "./data";

export function useTeam(): AgentProfile[] {
  return useCommand<AgentProfile[]>("ws.agent.list", {}).data ?? [];
}

/** Чия це розмова (або кого вибрано для нової): профіль агента команди чи головна Іскра. */
export function useCurrentAgent(threadId: string | null): {
  profile: AgentProfile | null;
  color: string;
  shape: string;
} {
  const { agentId } = useAgentUi();
  const team = useTeam();
  const thread = useCommand<{ thread: Thread }>(
    "agent.thread.get",
    { id: threadId ?? "" },
    { skip: !threadId },
  );
  const id = threadId ? (thread.data?.thread.agentId ?? null) : agentId;
  const profile = team.find((a) => a.id === id) ?? null;
  return { profile, color: profile?.color ?? "blue", shape: profile?.shape ?? "star" };
}
