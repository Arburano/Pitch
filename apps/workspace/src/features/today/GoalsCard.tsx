import { Icon, Skeleton } from "@study/ui";
import type { GoalGroup } from "@study/workspace-module";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { useCommand } from "../../shared/data";
import { SectionTitle } from "../../shared/ui";

/** Цілі тижня й скільки виконано за рік і квартал; тап — екран «Цілі». */
export function GoalsCard() {
  const { t } = useI18n();
  const q = useCommand<GoalGroup[]>("ws.goal.list", {});
  if (q.status === "loading") return <Skeleton className="mt-5 h-16 rounded-2xl" />;
  if (q.status !== "ready") return null;
  const week = q.data.find((g) => g.period === "week");
  const rest = q.data.filter((g) => g.period !== "week" && g.goals.length > 0);
  return (
    <section>
      <SectionTitle
        title={t("goals.week")}
        action={
          <a
            href={href({ tab: "today", view: "goals" })}
            className="t-body inline-flex items-center gap-0.5 text-on-surface-muted transition-state hover:text-on-surface touch:-my-3 touch:min-h-11"
          >
            {t("goals.all")}
            <Icon name="chevron_right" size={18} />
          </a>
        }
      />
      {week && week.goals.length > 0 ? (
        <ul className="flex flex-col gap-1 py-1">
          {week.goals.map((g) => (
            <li key={g.id} className="t-body flex items-center gap-2">
              <Icon
                name={g.doneAt ? "check_circle" : "radio_button_unchecked"}
                size={16}
                className="shrink-0 text-on-surface-muted"
              />
              <span className={g.doneAt ? "truncate line-through opacity-60" : "truncate"}>
                {g.title}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="t-body text-on-surface-muted">{t("goals.weekEmpty")}</p>
      )}
      {rest.map((g) => (
        <p key={g.period} className="t-meta text-on-surface-muted">
          {t(`goals.period.${g.period}`)}:{" "}
          {t("count.of", { done: g.goals.filter((x) => x.doneAt).length, total: g.goals.length })}
        </p>
      ))}
    </section>
  );
}
