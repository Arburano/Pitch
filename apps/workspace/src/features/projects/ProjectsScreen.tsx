import { cn, Icon, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import { addDays, type ProjectWithStats } from "@study/workspace-module";
import { type ReactNode, useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { useAgentUi } from "../../shared/agent";
import { filterProjects, PROJECT_SORTS, type ProjectSort, projectIcon } from "../../shared/board";
import { errorMessage, ReadOnlyError, useCommand, useWorkspace } from "../../shared/data";
import { dateFieldLabel, dayMonth, dueLabel, todayLocal } from "../../shared/format";
import { MenuButton } from "../../shared/notes";
import { useProjectActions } from "../../shared/projectActions";
import { Say, useSay } from "../../shared/Say";
import { useSpark } from "../../shared/Spark";
import { lateProject, projectSay } from "../../shared/sayText";
import { ActionButton, Empty, ErrorCard, HeaderAdd, Pills, Segments } from "../../shared/ui";

type Status = "active" | "paused" | "done";

export function ProjectsScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const projectActions = useProjectActions();
  const [status, setStatus] = useState<Status>("active");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<ProjectSort>("activity");
  const [searching, setSearching] = useState(false);
  const today = todayLocal();
  const all = useCommand<ProjectWithStats[]>("ws.project.list", { all: true });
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
          <Skeleton key={i} className="h-24 rounded-2xl" />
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
          "grid",
          layout === "expanded"
            ? "grid-cols-[repeat(auto-fill,minmax(var(--inspector-w),1fr))] gap-x-12"
            : layout === "compact"
              ? "grid-cols-1"
              : "grid-cols-2 gap-x-7",
        )}
      >
        {shown.map((p) => (
          <ProjectRow key={p.id} project={p} today={today} />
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

  const closeSearch = () => {
    setSearching(false);
    setQ("");
  };
  return (
    <ScreenShell
      header={{
        title: t("projects.title"),
        plain: true,
        large: true,
        actions: (
          <>
            <IconButton
              icon={searching ? "search_off" : "search"}
              label={t(searching ? "projects.searchClose" : "projects.searchOpen")}
              aria-expanded={searching}
              onClick={() => (searching ? closeSearch() : setSearching(true))}
              className="rounded-full"
            />
            <MenuButton
              icon="swap_vert"
              label={t("projects.sortLabel")}
              items={PROJECT_SORTS.map((s) => ({
                icon: s === sort ? "check" : "",
                label: t(`projects.sort.${s}`),
                onSelect: () => setSort(s),
              }))}
            />
            {layout === "expanded" ? (
              <ActionButton tone="accent" icon="add" onClick={() => projectActions.create()}>
                {t("projects.addShort")}
              </ActionButton>
            ) : (
              <HeaderAdd label={t("projects.add")} onClick={() => projectActions.create()} />
            )}
          </>
        ),
      }}
      primary={
        <div className="flex flex-col gap-3 pb-4">
          {searching && (
            <label className="flex h-12 items-center gap-2.5 rounded-full bg-surface px-4 text-on-surface-muted focus-within:ring-accent">
              <Icon name="search" size={20} />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && closeSearch()}
                placeholder={t("projects.search")}
                aria-label={t("projects.search")}
                // biome-ignore lint/a11y/noAutofocus: поле щойно відкрили кнопкою «Пошук»
                autoFocus
                className="t-task min-w-0 flex-1 bg-transparent font-normal text-on-surface outline-none placeholder:text-on-surface-muted"
              />
            </label>
          )}
          <Pills<Status>
            label={t("projects.segment")}
            value={status}
            onChange={setStatus}
            options={(["active", "paused", "done"] as const).map((s) => ({
              value: s,
              label: label(s),
            }))}
          />
          <ProjectsSay projects={all.data} today={today} />
          {list}
        </div>
      }
    />
  );
}

/** Іскра помітила прострочений дедлайн: перенести на два тижні одним натиском. */
function ProjectsSay({
  projects,
  today,
}: {
  projects: ProjectWithStats[] | undefined;
  today: string;
}) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const agent = useAgentUi();
  const { celebrate } = useSpark();
  const [busy, setBusy] = useState(false);
  const p = projects ? lateProject(projects, today) : null;
  const state = useSay("project", p ? `${p.id}:${p.dueDate}` : null);
  if (!p) return null;
  const next = addDays(today, 14);
  const setDue = (dueDate: string | null) => mutate("ws.project.update", { id: p.id, dueDate });
  const fail = (e: unknown) => {
    console.error("workspace: moving the project deadline failed", e);
    agent.notice(e instanceof ReadOnlyError ? t("readonly.error") : errorMessage(e));
  };
  const move = async () => {
    setBusy(true);
    try {
      await setDue(next);
      celebrate();
      agent.notice(t("say.projectMoved", { date: dayMonth(next, locale) }), {
        label: t("common.undo"),
        run: () => void setDue(p.dueDate).catch(fail),
      });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Say
      state={state}
      text={projectSay(p, next, locale, t)}
      action={{ label: t("say.projectMove"), busy, disabled: readOnly, run: () => void move() }}
      later={t("say.projectKeep")}
    />
  );
}

/** Рядок проєкту: назва, «1 з 4», поділки (одна — одна задача) і найближчий крок. */
function ProjectRow({ project: p, today }: { project: ProjectWithStats; today: string }) {
  const { t, locale } = useI18n();
  const next = p.nextTask;
  const late = p.dueDate !== null && p.dueDate < today && p.status !== "done";
  return (
    <li className="border-b border-outline-variant">
      <a
        href={href({ tab: "projects", projectId: p.id })}
        className="-mx-3 flex flex-col rounded-xl px-3 py-4 transition-state hover:bg-surface"
      >
        <span className="flex items-center gap-3">
          <span className="inline-flex text-on-surface-muted">
            <Icon name={projectIcon(p.icon)} size={24} />
          </span>
          <span className="t-title min-w-0 flex-1 break-words">{p.name}</span>
          <span className="t-body text-on-surface-variant tabular-nums">
            {t("count.of", { done: p.counts.done, total: p.counts.total })}
          </span>
        </span>
        <Segments
          done={p.counts.done}
          total={p.counts.total}
          label={p.name}
          className="mt-3 mb-2.5"
        />
        {p.dueDate && (
          <span className={cn("t-body", late ? "text-danger" : "text-on-surface-muted")}>
            {t(late ? "projects.deadlineOverdue" : "projects.deadline", {
              date: dateFieldLabel(p.dueDate, today, locale, t),
            })}
          </span>
        )}
        <span className="t-body flex min-w-0 text-on-surface-muted">
          {next?.dueLocalDate ? (
            <>
              <span className="shrink-0 pr-1.5">{t("projects.next")}</span>
              <span className="truncate font-medium text-on-surface-variant">{next.title}</span>
              <span className="shrink-0">
                , {inline(dueLabel(next.dueLocalDate, next.dueLocalTime, today, locale, t))}
              </span>
            </>
          ) : (
            t("projects.noNext")
          )}
        </span>
        {p.counts.overdue > 0 && (
          <span className="t-body text-danger">
            {t("projects.overdue", { n: p.counts.overdue })}
          </span>
        )}
      </a>
    </li>
  );
}

/** Мітка дати посеред речення: «Сьогодні · 15:00» → «сьогодні, 15:00». */
const inline = (s: string) => (s.charAt(0).toLocaleLowerCase() + s.slice(1)).replace(" · ", ", ");
