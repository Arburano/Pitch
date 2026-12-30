import { cn, IconButton, ScreenShell, Skeleton, useLayoutClass } from "@study/ui";
import { type Goal, type GoalGroup, shiftPeriod } from "@study/workspace-module";
import { type FormEvent, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorMessage, useCommand, useWorkspace } from "../../shared/data";
import { dayMonth } from "../../shared/format";
import { ActionButton, ErrorCard, SectionTitle, TaskCheck } from "../../shared/ui";

type Keys = Partial<Record<GoalGroup["period"], string>>;

/** Цілі на тиждень, квартал і рік; стрілки гортають періоди. */
export function GoalsScreen() {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const [keys, setKeys] = useState<Keys>({});
  const q = useCommand<GoalGroup[]>("ws.goal.list", { keys }, { keepPrevious: true });
  const groups = q.data ? [...q.data].reverse() : [];
  return (
    <ScreenShell
      header={{
        heading: t("goals.title"),
        plain: true,
        large: true,
        actions: (
          <IconButton
            icon="arrow_back"
            label={t("common.back")}
            onClick={() => go({ tab: "today" })}
            className="rounded-full"
          />
        ),
      }}
      primary={
        q.status === "error" ? (
          <ErrorCard title={t("goals.error")} message={q.message} onRetry={q.retry} />
        ) : !q.data ? (
          <Skeleton className="h-48 rounded-2xl" />
        ) : (
          <div
            className={cn(
              "pb-6",
              layout === "expanded" ? "grid grid-cols-3 items-start gap-8" : "flex flex-col",
            )}
          >
            {groups.map((g) => (
              <Group
                key={g.period}
                group={g}
                onShift={(step) =>
                  setKeys((k) => ({ ...k, [g.period]: shiftPeriod(g.period, g.key, step) }))
                }
              />
            ))}
          </div>
        )
      }
    />
  );
}

function Group({ group, onShift }: { group: GoalGroup; onShift(step: number): void }) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useWorkspace();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const run = (id: string, input: unknown) => {
    setError(null);
    return mutate(id, input).catch((e: unknown) => setError(errorMessage(e)));
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    void run("ws.goal.add", { period: group.period, key: group.key, title });
  };
  const label =
    group.period === "year"
      ? group.key
      : group.period === "quarter"
        ? t("goals.quarterLabel", { q: group.key.slice(-1), year: group.key.slice(0, 4) })
        : `${dayMonth(group.from, locale)} – ${dayMonth(group.to, locale)}`;
  return (
    <section>
      <SectionTitle title={t(`goals.period.${group.period}`)} />
      <div className="flex items-center gap-1 pb-1">
        <IconButton icon="chevron_left" label={t("goals.prev")} onClick={() => onShift(-1)} />
        <span className="t-label min-w-0 flex-1 text-center text-on-surface-variant">{label}</span>
        <IconButton icon="chevron_right" label={t("goals.next")} onClick={() => onShift(1)} />
      </div>
      <ul className="flex flex-col">
        {group.goals.map((g: Goal) => (
          <li key={g.id} className="flex items-center gap-2">
            <TaskCheck
              done={g.doneAt !== null}
              overdue={false}
              label={t("goals.done", { title: g.title })}
              onClick={() => void run("ws.goal.update", { id: g.id, done: g.doneAt === null })}
            />
            <span
              className={cn("t-body min-w-0 flex-1 py-2", g.doneAt && "line-through opacity-60")}
            >
              {g.title}
            </span>
            <IconButton
              icon="close"
              label={t("goals.delete", { title: g.title })}
              disabled={readOnly}
              onClick={() => void run("ws.goal.delete", { id: g.id })}
              className="text-on-surface-muted"
            />
          </li>
        ))}
      </ul>
      {group.goals.length === 0 && (
        <p className="t-body py-2 text-on-surface-muted">{t("goals.empty")}</p>
      )}
      <form onSubmit={add} className="flex gap-2 pt-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={200}
          disabled={readOnly}
          aria-label={t("goals.add")}
          placeholder={t("goals.add")}
          className="t-body min-h-11 min-w-0 flex-1 rounded-xl bg-surface px-3 outline-none placeholder:text-on-surface-muted focus:bg-surface-high"
        />
        <ActionButton type="submit" icon="add" disabled={readOnly || !draft.trim()}>
          {t("goals.addButton")}
        </ActionButton>
      </form>
      {error && <p className="t-meta pt-1 text-danger">{error}</p>}
    </section>
  );
}
