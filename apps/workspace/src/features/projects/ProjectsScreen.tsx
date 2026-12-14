import {
  cn,
  Icon,
  IconButton,
  ScreenShell,
  SegmentedControl,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import type { ProjectWithStats, TaskView } from "@study/workspace-module";
import { type ReactNode, useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { useCommand } from "../../shared/data";
import { dueLabel, todayLocal } from "../../shared/format";
import { Empty, ErrorCard } from "../../shared/ui";

type Status = "active" | "paused" | "done";

export function ProjectsScreen() {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const [status, setStatus] = useState<Status>("active");
  const today = todayLocal();
  const all = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
  const dueToday = useCommand<TaskView[]>("ws.task.list", { open: true, from: today, to: today });
  const count = (s: Status) => all.data?.filter((p) => p.status === s).length ?? 0;
  const label = (s: Status) => {
    const n = count(s);
    return all.data && n && s !== "done" ? `${t(`projects.${s}`)} · ${n}` : t(`projects.${s}`);
  };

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
    list = <Empty icon="folder_open" title={t("projects.empty")} />;
  } else {
    const shown = all.data.filter((p) => p.status === status);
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
    ) : (
      <Empty icon="folder_open" title={t("projects.emptySegment")} />
    );
  }

  return (
    <ScreenShell
      header={{
        title: t("projects.title"),
        large: true,
        actions: <IconButton icon="create_new_folder" label={t("projects.add")} disabled />,
      }}
      primary={
        <div className="flex flex-col gap-4">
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
  return (
    <li>
      <a
        href={href({ tab: "projects", projectId: p.id })}
        className="flex h-full flex-col rounded-2xl bg-surface p-4 transition-state hover:bg-surface-high"
      >
        <span className="t-title">{p.name}</span>
        {p.goal && (
          <span className="t-label mt-0.5 font-normal text-on-surface-variant">{p.goal}</span>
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
        <span className="t-meta mt-3 flex justify-between gap-3 text-on-surface-muted">
          <span>
            {t("projects.open", { n: p.counts.open })} · {t("projects.today", { n: todayCount })}
          </span>
        </span>
      </a>
    </li>
  );
}
