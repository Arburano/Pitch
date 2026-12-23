import { EXERCISES, type SessionStep } from "@study/core";
import { cn, Icon, Skeleton } from "@study/ui";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useI18n } from "../../shared/i18n";
import { CheckRow } from "../../shared/training/CheckRow";
import { type CheckData, loadCheck, loadSession } from "../../shared/training/data";
import { formatLevel, formatScore, SKILL_ICONS } from "../../shared/training/format";
import { useUsualWpm } from "../../shared/training/reading";
import { BigLink, RowLink } from "../../shared/ui/Big";
import { HeroScreen } from "../../shared/ui/HeroScreen";
import { loadStats, type StatsMap } from "./results";

/** «Мозок»: сесія дня, перевірка здібностей і всі вправи. */
export function BrainScreen() {
  const { t, locale } = useI18n();
  const [stats, setStats] = useState<StatsMap | null>(null);
  const [plan, setPlan] = useState<SessionStep[] | null>(null);
  const [check, setCheck] = useState<CheckData | null>(null);
  const wpm = useUsualWpm();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    Promise.all([loadStats(), loadSession(), loadCheck()])
      .then(([s, p, c]) => {
        setStats(s);
        setPlan(p);
        setCheck(c);
      })
      .catch(() => setFailed(true));
  }, []);

  const left = plan?.filter((s) => !s.done).length ?? 0;
  return (
    <HeroScreen art="brain" title={t("nav.brain")}>
      {failed ? (
        <p className="t-body-md text-error" role="alert">
          {t("training.loadFailed")}
        </p>
      ) : !plan ? (
        <Skeleton className="h-28 w-full" />
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 className="t-title-lg">
              {t(left === 0 ? "training.sessionDone" : "training.session")}
            </h2>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {plan.map((s) => (
                <li
                  key={s.id}
                  className={cn(
                    "flex items-center gap-1 t-body-md",
                    s.done ? "text-accent" : "text-on-surface-variant",
                  )}
                >
                  {s.done && <Icon name="check" size={16} />}
                  {t(`training.exercises.${s.id}.title`)}
                </li>
              ))}
            </ul>
          </div>
          {left > 0 && (
            <BigLink to="/brain/session">
              {left < plan.length
                ? t("training.sessionContinue")
                : t("training.sessionStart", { count: plan.length })}
            </BigLink>
          )}
        </>
      )}
      <RowLink
        to="/brain/test"
        icon="neurology"
        title={t("quick.title")}
        aside={t("quick.minutes")}
      />
      <CheckRow check={check} />
      <RowLink
        to="/brain/reading"
        icon="speed"
        title={t("reading.title")}
        aside={wpm ? t("reading.wpm", { value: wpm }) : undefined}
      />
      <h2 className="pt-2 t-title-lg">{t("training.all")}</h2>
      <ul className="flex flex-col">
        {EXERCISES.map((info) => {
          const own = stats?.[info.id];
          return (
            <li key={info.id}>
              <Link
                to="/brain/$exerciseId"
                params={{ exerciseId: info.id }}
                className="flex min-h-14 items-center gap-3 rounded-md py-2 transition-state mouse:hover:text-accent"
              >
                <Icon name={SKILL_ICONS[info.skill]} className="text-accent" />
                <span className="min-w-0 flex-1 t-title-md">
                  {t(`training.exercises.${info.id}.title`)}
                </span>
                <span className="shrink-0 t-body-md text-on-surface-variant tabular-nums">
                  {own?.best !== undefined
                    ? formatScore(t, locale, info, own.best)
                    : own?.attempts && info.levelled
                      ? formatLevel(t, info, own.nextLevel)
                      : ""}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </HeroScreen>
  );
}
