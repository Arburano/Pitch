import { cn, Icon, ScreenShell, SegmentedControl, Skeleton, useLayoutClass } from "@study/ui";
import type { ProjectWithStats, TaskView } from "@study/workspace-module";
import { type ReactNode, useId, useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { filterProjects, PROJECT_SORTS, type ProjectSort, projectIcon } from "../../shared/board";
import { useCommand } from "../../shared/data";
import { dateFieldLabel, dueLabel, todayLocal } from "../../shared/format";
import { useProjectActions } from "../../shared/projectActions";
import { ActionButton, Empty, ErrorCard } from "../../shared/ui";

type Status = "active" | "paused" | "done";

export function ProjectsScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const projectActions = useProjectActions();
  const [status, setStatus] = useState<Status>("active");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<ProjectSort>("activity");
  const ids = useId();
  const today = todayLocal();
  const all = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
  const dueToday = useCommand<TaskView[]>("ws.task.list", { open: true, from: today, to: today });
  const found = all.data ? filterProjects(all.data, q, sort, locale) : [];
  const count = (s: Status) => found.filter((p) => p.status === s).length;
  const label = (s: Status) =>
    all.data ? `${t(`projects.${s}`)} ${count(s)}` : t(`projects.${s}`);
  const createButton = (
    <ActionButton tone="accent" icon="add" onClick={() => projectActions.create()}>
      {t("projects.createFirst")}
    </ActionButton>
  );

  let list: ReactNode;
  if (all.status === "error") {
    list = <ErrorCard title={t("projects.error")} message={all.message} onRetry={all.retry} />;
  } else if (!all.data) {
    list = (
      <div className="flex flex-col gap-3" aria-busy>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-40 rounded-2xl" />
        ))}
      </div>
    );
  } else if (all.data.length === 0) {
    list = (
      <Empty
        icon="create_new_folder"
        title={t("projects.empty")}
        text={t("projects.emptyText")}
        action={createButton}
      />
    );
  } else {
    const shown = found.filter((p) => p.status === status);
    list = shown.length ? (
      <ul
        className={cn(
          "grid gap-3 pb-fab",
          layout === "compact" ? "grid-cols-1" : "grid-cols-2",
          layout === "expanded" &&
            "grid-cols-[repeat(auto-fill,minmax(var(--inspector-w),1fr))] pb-6",
        )}
      >
        {shown.map((p) => (
          <ProjectCard
            key={p.id}
            project={p}
            today={today}
            todayCount={dueToday.data?.filter((x) => x.projectId === p.id).length ?? 0}
          />
        ))}
      </ul>
    ) : q.trim() ? (
      <p className="t-body py-6 text-center text-on-surface-muted">
        {t("projects.searchEmpty", { q: q.trim() })}
      </p>
    ) : (
      <Empty
        icon="folder_open"
        title={t("projects.emptySegment")}
        action={status === "active" ? createButton : undefined}
      />
    );
  }

  return (
    <ScreenShell
      header={{
        title: t("projects.title"),
        large: true,
        actions:
          layout === "compact" ? undefined : (
            <ActionButton tone="accent" icon="add" onClick={() => projectActions.create()}>
              {t("projects.addShort")}
            </ActionButton>
          ),
      }}
      primary={
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex h-11 min-w-0 flex-1 basis-60 items-center gap-2.5 rounded-full bg-surface px-4 text-on-surface-muted focus-within:ring-accent">
              <Icon name="search" size={20} />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t("projects.search")}
                aria-label={t("projects.search")}
                className="t-task min-w-0 flex-1 bg-transparent font-normal text-on-surface outline-none placeholder:text-on-surface-muted"
              />
            </label>
            <label
              htmlFor={`${ids}-sort`}
              className="t-meta flex items-center gap-1.5 text-on-surface-muted"
            >
              <Icon name="swap_vert" size={16} />
              <span className="sr-only">{t("projects.sortLabel")}</span>
              <span aria-hidden="true">{t("sort.label")} ·</span>
              <select
                id={`${ids}-sort`}
                value={sort}
                onChange={(e) => setSort(e.target.value as ProjectSort)}
                className="t-meta h-9 cursor-pointer rounded-md bg-transparent font-semibold text-on-surface outline-none touch:h-11"
              >
                {PROJECT_SORTS.map((s) => (
                  <option key={s} value={s} className="bg-surface">
                    {t(`projects.sort.${s}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <SegmentedControl
            block={layout === "compact"}
            label={t("projects.segment")}
            value={status}
            onChange={setStatus}
            options={(["active", "paused", "done"] as const).map((s) => ({
              value: s,
              label: label(s),
            }))}
          />
          {list}
        </div>
      }
    />
  );
}

function ProjectCard({
  project: p,
  today,
  todayCount,
}: {
  project: ProjectWithStats;
  today: string;
  todayCount: number;
}) {
  const { t, locale } = useI18n();
  const pct = p.counts.total ? Math.round((p.counts.done / p.counts.total) * 100) : 0;
  const next = p.nextTask;
  const late = p.dueDate !== null && p.dueDate < today && p.status !== "done";
  return (
    <li>
      <a
        href={href({ tab: "projects", projectId: p.id })}
        className="flex h-full flex-col rounded-2xl bg-surface p-4 transition-state hover:bg-surface-high"
      >
        <span className="flex items-start gap-2.5">
          <span className="mt-0.5 inline-flex text-on-surface-variant">
            <Icon name={projectIcon(p.icon)} size={20} />
          </span>
          <span className="t-title min-w-0 flex-1 break-words">{p.name}</span>
        </span>
        {p.goal && (
          <span className="t-label mt-0.5 line-clamp-2 font-normal text-on-surface-variant">
            {p.goal}
          </span>
        )}
        <span className="mt-3.5 flex items-center gap-3">
          <span
            role="progressbar"
            aria-label={p.name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            className="h-2 flex-1 overflow-hidden rounded-full bg-surface-high"
          >
            <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
          </span>
          <b className="t-meta font-semibold tabular-nums">
            {p.counts.done}/{p.counts.total}
          </b>
        </span>
        <span className="t-meta mt-3 flex min-w-0 items-center gap-1.5">
          <span className="inline-flex text-accent">
            <Icon name="schedule" size={16} />
          </span>
          <span className="text-on-surface-muted">{t("projects.next")}</span>
          {next?.dueLocalDate ? (
            <span className="truncate font-semibold">
              {dueLabel(next.dueLocalDate, next.dueLocalTime, today, locale, t)} · {next.title}
            </span>
          ) : (
            <span className="text-on-surface-muted">{t("projects.noNext")}</span>
          )}
        </span>
        <span className="t-meta mt-3 flex flex-wrap justify-between gap-x-3 gap-y-1 text-on-surface-muted">
          <span>
            {t("projects.open", { n: p.counts.open })} · {t("projects.today", { n: todayCount })}
            {p.counts.overdue > 0 && (
              <span className="text-danger">
                {" "}
                · {t("projects.overdue", { n: p.counts.overdue })}
              </span>
            )}
          </span>
          {p.dueDate && (
            <span className={cn("inline-flex items-center gap-1", late && "text-danger")}>
              <Icon name="flag" size={16} />
              {t(late ? "projects.deadlineOverdue" : "projects.deadline", {
                date: dateFieldLabel(p.dueDate, today, locale, t),
              })}
            </span>
          )}
        </span>
      </a>
    </li>
  );
}
