import type { PlanPreview, WeekSpec } from "@study/sport-module";
import { cn, MetaLabel } from "@study/ui";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n";
import { repsRange, weekdayName } from "../../shared/format";
import { localName } from "../../shared/hooks";
import { Section } from "../../shared/ui";

/** Картка плану `--g-hero-sp`: підпис, назва, факти, смуга тижнів (поточний — білий). */
export function PlanHero({
  label,
  aside,
  name,
  facts,
  lengthWeeks,
  weeks,
  current,
  action,
  children,
}: {
  label: ReactNode;
  aside?: ReactNode;
  name: string;
  facts: string[];
  lengthWeeks: number;
  weeks: readonly WeekSpec[];
  /** Поточний тиждень (null — блок ще не почався / перегляд). */
  current: number | null;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section className="bg-hero-sp flex flex-col gap-4 rounded-xl p-5" aria-label={name}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <span className="t-label-sm opacity-85">{label}</span>
        <span className="flex items-center gap-2">
          {aside && <span className="t-label-sm opacity-85">{aside}</span>}
          {action}
        </span>
      </div>
      <h2 className="t-headline-lg break-words">{name}</h2>
      <p className="t-body-lg opacity-90">{facts.join(" · ")}</p>
      <ol className="flex gap-2" aria-label={t("plan.weekStrip")}>
        {Array.from({ length: lengthWeeks }, (_, i) => i + 1).map((n) => {
          const deload = weeks.find((w) => w.week === n)?.deload === true;
          const state =
            current === null ? "next" : n < current ? "done" : n === current ? "now" : "next";
          return (
            <li
              key={n}
              aria-current={state === "now" ? "step" : undefined}
              className={cn(
                "flex h-11 min-w-0 flex-1 items-center justify-center rounded-md t-label-lg tabular-nums",
                state === "now"
                  ? "bg-on-hero text-bg"
                  : state === "done"
                    ? "bg-hero-chip text-on-hero"
                    : deload
                      ? "border border-on-surface-variant text-on-hero"
                      : "bg-bg/60 text-on-hero",
              )}
            >
              {deload ? `${n} · D` : n}
            </li>
          );
        })}
      </ol>
      {children}
    </section>
  );
}

/** Факти плану з перегляду: «4 дні · 6 тижнів · розвантаження — тиждень 6». */
export function previewFacts(p: PlanPreview, t: ReturnType<typeof useI18n>["t"]): string[] {
  return [
    t("plan.daysPerWeek", { n: p.daysPerWeek }),
    t("plan.weeks", { n: p.lengthWeeks }),
    p.deloadWeeks.length ? t("preview.deload", { weeks: p.deloadWeeks.join(", ") }) : null,
  ].filter((x): x is string => x !== null);
}

const range = (r: PlanPreview["days"][number]["items"][number]["reps"]) =>
  r === null ? "" : typeof r === "number" ? String(r) : repsRange(r.min, r.max);

/** Дні перегляду (14): назва · день тижня, вправи з «4 × 6–8 · RIR 2». */
export function PreviewDays({ preview, grid }: { preview: PlanPreview; grid?: boolean }) {
  const { t, locale } = useI18n();
  return (
    <Section title={t("preview.days")}>
      <ul className={cn("gap-3", grid ? "grid grid-cols-2" : "flex flex-col")}>
        {preview.days.map((d) => (
          <li key={d.key} className="flex flex-col gap-2 rounded-xl bg-surface p-4">
            <span className="flex items-baseline justify-between gap-3">
              <span className="t-title-lg">{localName(d, locale)}</span>
              <MetaLabel>
                {[
                  d.weekday ? weekdayName(d.weekday, locale) : null,
                  t("train.exercises", { n: d.items.length }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </MetaLabel>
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
                    {it.group ? `${it.group} · ` : ""}
                    {locale === "uk" ? (it.exerciseUk ?? it.exercise) : it.exercise}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {[`${it.sets} × ${target}`, it.rir !== null ? `RIR ${range(it.rir)}` : null]
                      .filter(Boolean)
                      .join(" · ")}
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
