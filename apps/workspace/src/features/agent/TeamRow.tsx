import { cn, Icon } from "@study/ui";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { AgentAvatar } from "../../shared/Spark";
import { useTeam } from "../../shared/team";

/** Кому писати в новій розмові: головна Іскра й агенти команди; «+» — шторка команди. */
export function TeamRow() {
  const { t } = useI18n();
  const agent = useAgentUi();
  const team = useTeam();
  if (team.length === 0) return null;
  const all = [{ id: null, name: t("team.main"), color: "blue", shape: "star" }, ...team];
  return (
    <div data-team-row className="mt-4 flex justify-center gap-2 overflow-x-auto px-2 pb-1">
      {all.map((a) => {
        const active = agent.agentId === a.id;
        return (
          <button
            key={a.id ?? "main"}
            type="button"
            aria-pressed={active}
            onClick={() => agent.setAgentId(a.id)}
            className={cn(
              "flex w-18 shrink-0 flex-col items-center gap-1 rounded-2xl py-2 transition-state",
              active ? "bg-surface-high" : "hover:bg-surface-high",
            )}
          >
            <AgentAvatar color={a.color} shape={a.shape} size={36} />
            <span className="t-meta w-full truncate px-1">{a.name}</span>
          </button>
        );
      })}
      <button
        type="button"
        aria-label={t("team.add")}
        onClick={agent.openTeam}
        className="flex w-12 shrink-0 items-center justify-center rounded-2xl text-on-surface-muted transition-state hover:bg-surface-high"
      >
        <Icon name="add" size={24} />
      </button>
    </div>
  );
}
