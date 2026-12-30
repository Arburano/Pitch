import { AgentError, type ProposalView } from "@study/agent-module";
import { cn, Icon, IconButton } from "@study/ui";
import type { ProjectWithStats } from "@study/workspace-module";
import { useMemo, useState } from "react";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { describeProposal, groupKind, isEditable } from "../../shared/agentFormat";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { noteDate } from "../../shared/notesFormat";
import { useSpark } from "../../shared/Spark";
import { formatMinutes } from "../../shared/timer";
import { ActionButton, AgentMark, TaskCheck } from "../../shared/ui";

const KIND_ICON = {
  task: "task_alt",
  note: "description",
  project: "folder",
  agent: "group_add",
  change: "edit",
};

/**
 * Картка пропозиції (07, D1): перелік змін із галочками, «Підтвердити» (позначені), «Змінити»
 * (у картці на кілька змін — олівець у рядку кожної задачі / нотатки) і «Відхилити». Нічого не змінюється
 * без натискання: застосування — `agent.proposal.apply`, відмова — `agent.proposal.reject`.
 */
export function ProposalCard({
  proposals,
  source,
}: {
  proposals: ProposalView[];
  /** Скринька «Пропозиції»: розмова-джерело й час. */
  source?: { title: string | null; onOpen?: () => void };
}) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const { celebrate } = useSpark();
  const projects = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
  const names = useMemo(
    () => new Map(projects.data?.map((p) => [p.id, p.name]) ?? []),
    [projects.data],
  );
  const pending = proposals.filter((p) => p.status === "pending");
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const checked = pending.filter((p) => !unchecked.has(p.id));
  const multi = proposals.length > 1;
  const lines = proposals.map((p) => ({
    p,
    line: describeProposal(p, names, t("inbox"), (n) => formatMinutes(n, t)),
  }));
  const kind = groupKind(proposals);
  const title = multi
    ? t("proposal.groupTitle", { kind: t(`proposal.kind.${kind}`), n: proposals.length })
    : (lines[0]?.line.title ?? "");

  const run = async (command: "agent.proposal.apply" | "agent.proposal.reject") => {
    if (busy || checked.length === 0) return;
    setBusy(true);
    let ok = 0;
    for (const p of checked) {
      try {
        await mutate(command, { id: p.id });
        ok++;
      } catch (e) {
        if (!(e instanceof AgentError)) console.error(`workspace: ${command} failed`, e);
        agent.notice(
          e instanceof ReadOnlyError
            ? t("readonly.error")
            : t("proposal.failed", { message: errorMessage(e) }),
        );
        break;
      }
    }
    setBusy(false);
    if (ok > 0) {
      if (command === "agent.proposal.apply") celebrate();
      agent.notice(
        t(command === "agent.proposal.apply" ? "proposal.appliedN" : "proposal.rejectedN", {
          n: ok,
        }),
      );
    }
  };

  // У картці на кілька змін «Змінити» стоїть у кожному рядку.
  const one = multi ? undefined : pending[0];
  const canEdit = one !== undefined && isEditable(one);
  const statusOf = (p: ProposalView) =>
    p.status === "applied"
      ? p.decisionNote === "edited"
        ? t("proposal.appliedEdited")
        : t("proposal.applied")
      : p.status === "rejected"
        ? t("proposal.rejected")
        : null;

  return (
    <section
      aria-label={`${t("proposal.label")}: ${title}`}
      className={cn(
        "flex flex-col gap-2 rounded-3xl p-4.5",
        pending.length ? "bg-proposal" : "bg-surface",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        {multi ? (
          <h3 className={cn("t-title break-words", !pending.length && "text-on-surface-variant")}>
            {title}
          </h3>
        ) : (
          <p className="t-meta flex items-center gap-2 font-normal text-on-surface-variant">
            <AgentMark size={16} />
            {t("proposal.label")}
          </p>
        )}
        {source && (
          <span className="t-caption shrink-0 text-on-surface-muted">
            {noteDate(proposals[0]?.createdAt ?? null, locale, t)}
          </span>
        )}
      </div>
      {source?.title && (
        <button
          type="button"
          onClick={source.onOpen}
          className="t-meta -mt-1 self-start font-normal text-left text-on-surface-muted underline-offset-2 hover:text-on-surface hover:underline touch:min-h-11"
        >
          {t("proposal.fromThread", { title: source.title })}
        </button>
      )}
      <ul className="flex flex-col">
        {lines.map(({ p, line }) => {
          const status = statusOf(p);
          const isChecked = p.status === "pending" && !unchecked.has(p.id);
          return (
            <li
              key={p.id}
              className={cn(
                "flex min-h-11 items-center gap-3 py-1",
                status && "text-on-surface-muted",
              )}
            >
              {multi && p.status === "pending" ? (
                <TaskCheck
                  square
                  done={isChecked}
                  label={t("proposal.select", { title: line.title })}
                  onClick={() =>
                    setUnchecked((s) => {
                      const next = new Set(s);
                      if (next.has(p.id)) next.delete(p.id);
                      else next.add(p.id);
                      return next;
                    })
                  }
                />
              ) : (
                <Icon
                  name={
                    p.status === "applied"
                      ? "check_circle"
                      : p.status === "rejected"
                        ? "cancel"
                        : KIND_ICON[line.kind]
                  }
                  size={20}
                  className={p.status === "applied" ? "text-accent" : "text-on-surface-muted"}
                />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  className={cn(
                    multi ? "t-label break-words" : "t-task break-words",
                    p.status === "rejected" && "line-through decoration-surface-bright",
                  )}
                >
                  {line.title}
                </span>
                {(line.details.length > 0 || status) && (
                  <span className="t-caption truncate text-on-surface-muted">
                    {[status, ...line.details].filter(Boolean).join(" · ")}
                  </span>
                )}
              </span>
              {multi && p.status === "pending" && isEditable(p) && (
                <IconButton
                  icon="edit"
                  label={t("proposal.editTitle", { title: line.title })}
                  disabled={busy || readOnly}
                  onClick={() => agent.edit(p)}
                  className="-mr-2 shrink-0 rounded-full text-on-surface-variant"
                />
              )}
            </li>
          );
        })}
      </ul>
      {pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <ActionButton
            tone="accent"
            className="px-3.5"
            disabled={busy || readOnly || checked.length === 0}
            onClick={() => run("agent.proposal.apply")}
          >
            {multi && checked.length !== pending.length
              ? t("proposal.applyN", { n: checked.length })
              : t("proposal.apply")}
          </ActionButton>
          {one && (
            <ActionButton
              tone="quiet"
              className="px-3.5"
              disabled={busy || readOnly || !canEdit}
              title={canEdit ? undefined : t("proposal.notEditable")}
              onClick={() => agent.edit(one)}
            >
              {t("proposal.edit")}
            </ActionButton>
          )}
          <button
            type="button"
            disabled={busy || readOnly || checked.length === 0}
            onClick={() => run("agent.proposal.reject")}
            className="t-label h-10 rounded-full px-2 text-on-surface-variant transition-state hover:text-on-surface disabled:opacity-50 touch:h-11"
          >
            {t("proposal.reject")}
          </button>
        </div>
      )}
    </section>
  );
}
