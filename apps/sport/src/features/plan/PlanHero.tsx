import type { PlanPreview, WeekSpec } from "@study/sport-module";
import { cn } from "@study/ui";
import { useI18n } from "../../i18n";
import { repsRange, weekdayName } from "../../shared/format";
import { localName } from "../../shared/hooks";
import { Section } from "../../shared/ui";

/** Тижні блоку: минулі приглушені, поточний світлий, легший — пунктиром. */
export function WeekChips({
  lengthWeeks,
  weeks,
  current,
}: {
  lengthWeeks: number;
  weeks: readonly WeekSpec[];
  /** Поточний тиждень (null — блок ще не почався або це перегляд). */
  current: number | null;
}) {
  const { t } = useI18n();
  // Повторюваний тиждень без блоку: показувати нічого.
  if (lengthWeeks < 2) return null;
  return (
    <ol className="flex gap-1.5" aria-label={t("plan.weekStrip")}>
      {Array.from({ length: lengthWeeks }, (_, i) => i + 1).map((n) => {
        const deload = weeks.find((w) => w.week === n)?.deload === true;
        const now = n === current;
        return (
          <li
            key={n}
            aria-current={now ? "step" : undefined}
            title={deload ? t("plan.deloadWeek") : undefined}
            className={cn(
              "t-sp-num flex h-11 max-w-20 min-w-0 flex-1 items-center justify-center rounded-xl tabular-nums",
              now
                ? "bg-on-surface text-bg"
                : current !== null && n < current
                  ? "bg-surface-high text-on-surface-variant"
                  : deload
                    ? "border-[1.5px] border-dashed border-outline"
                    : "border border-outline-variant",
            )}
          >
            {n}
            {deload && <span className="sr-only">{t("plan.deloadWeek")}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** Факти плану з перегляду: «4 дні, 6 тижнів, шостий легший». */
export function previewFacts(p: PlanPreview, t: ReturnType<typeof useI18n>["t"]): string[] {
  return [
    t("plan.daysPerWeek", { n: p.daysPerWeek }),
    t("plan.weeks", { n: p.lengthWeeks }),
    p.deloadWeeks.length ? t("preview.deload", { weeks: p.deloadWeeks.join(", ") }) : null,
  ].filter((x): x is string => x !== null);
}

const range = (r: PlanPreview["days"][number]["items"][number]["reps"]) =>
  r === null ? "" : typeof r === "number" ? String(r) : repsRange(r.min, r.max);

/** Дні перегляду (14): назва й день тижня, вправи з «4 × 6–8, RIR 2». */
export function PreviewDays({ preview, grid }: { preview: PlanPreview; grid?: boolean }) {
  const { t, locale } = useI18n();
  return (
    <Section title={t("preview.days")}>
      <ul className={cn("gap-3", grid ? "grid grid-cols-2" : "flex flex-col")}>
        {preview.days.map((d) => (
          <li key={d.key} className="flex flex-col gap-2 rounded-xl bg-surface p-4">
            <span className="flex items-baseline justify-between gap-3">
              <span className="t-title-lg">{localName(d, locale)}</span>
              <span className="t-body-md text-on-surface-variant">
                {[
                  d.weekday ? weekdayName(d.weekday, locale) : null,
                  t("train.exercises", { n: d.items.length }),
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </span>
            {d.items.map((it, i) => {
              const target = it.reps
                ? range(it.reps)
                : it.durationSec
                  ? t("preview.seconds", { n: range(it.durationSec) })
                  : "";
              return (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: та сама вправа може бути двічі
                  key={i}
                  className="t-body-md flex justify-between gap-3 text-on-surface-variant"
                >
                  <span className="min-w-0 truncate">
                    {it.group ? `${it.group}. ` : ""}
                    {locale === "uk" ? (it.exerciseUk ?? it.exercise) : it.exercise}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {[`${it.sets} × ${target}`, it.rir !== null ? `RIR ${range(it.rir)}` : null]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </span>
              );
            })}
          </li>
        ))}
      </ul>
    </Section>
  );
}
