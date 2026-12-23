import { exercisesOf, growthStage, QUICK_STAGES, type QuickRun, quickPoints } from "@study/core";
import { Icon } from "@study/ui";
import { useI18n } from "../../../shared/i18n";
import { BigButton, BigLink } from "../../../shared/ui/Big";
import { STAGE_ICONS, STAGE_WORLDS } from "./types";

/** Профіль: чотири бали, де є куди рости і що для цього тренувати. */
export function QuickResults({ runs, onAgain }: { runs: QuickRun[]; onAgain: () => void }) {
  const { t, locale } = useI18n();
  const run = runs.at(-1);
  if (!run) return null;
  // Екран і миша дають різну швидкість, тому порівнюємо лише однакові пристрої.
  const before = runs.slice(0, -1).findLast((r) => r.input === run.input);
  const low = growthStage(run.values);
  const exercise = exercisesOf(low)[0];
  const num = (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 0 });
  return (
    <div className="flex flex-col gap-7 pb-6">
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 className="t-title-lg">{t("quick.profile")}</h2>
          <span className="t-body-md text-on-surface-variant">
            {new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(run.at)}
          </span>
        </div>
        <ul className="grid gap-3 landscape:grid-cols-2">
          {QUICK_STAGES.map((s) => {
            const points = quickPoints(s.id, run.values[s.id]);
            return (
              <li
                key={s.id}
                data-app="study"
                data-world={STAGE_WORLDS[s.id]}
                className="flex flex-col gap-3 rounded-lg bg-surface p-4.5 text-on-surface"
              >
                <div className="flex items-center gap-3">
                  <Icon name={STAGE_ICONS[s.id]} className="text-accent" />
                  <span className="min-w-0 flex-1 t-title-md">{t(`training.skills.${s.id}`)}</span>
                  <span className="t-title-lg text-accent tabular-nums">
                    {t("quick.points", { value: points })}
                  </span>
                </div>
                <span aria-hidden="true" className="flex gap-1">
                  {Array.from({ length: 20 }, (_, i) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: поділки шкали сталі
                      key={i}
                      className={
                        i < Math.round(points / 5)
                          ? "h-3.5 flex-1 rounded-[3px] bg-accent"
                          : "h-3.5 flex-1 rounded-[3px] bg-surface-high"
                      }
                    />
                  ))}
                </span>
                <span className="t-body-md text-on-surface-variant tabular-nums">
                  {[
                    t(`quick.raw.${s.id}`, { value: num(run.values[s.id]) }),
                    before && t("quick.before", { value: quickPoints(s.id, before.values[s.id]) }),
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="t-title-lg">{t("quick.growth", { skill: t(`training.skills.${low}`) })}</h2>
        <p className="t-body-lg">{t(`quick.growthHint.${low}`)}</p>
        {exercise && (
          <BigLink to={`/brain/${exercise.id}`}>
            {t("quick.train", { exercise: t(`training.exercises.${exercise.id}.title`) })}
          </BigLink>
        )}
        <BigButton tone="quiet" onClick={onAgain}>
          {t("quick.again")}
        </BigButton>
      </section>
      <p className="t-body-md text-on-surface-variant">{t("quick.note")}</p>
    </div>
  );
}
