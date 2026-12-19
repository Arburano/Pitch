import {
  type AnalyticsMuscles,
  MUSCLE_GROUPS,
  type MuscleGroup,
  type MuscleRow,
  TRACKED_MUSCLES,
} from "@study/sport-module";
import { Button, cn, MetaLabel, Sheet, Skeleton } from "@study/ui";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { BodyMap, type MuscleLevels } from "../../shared/BodyMap";
import { SrTable, TargetBars, type TargetRow, type TargetState } from "../../shared/charts";
import type { useCommand } from "../../shared/data";
import { capitalize, num } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import { ErrorCard } from "../../shared/ui";

type MusclesQ = ReturnType<typeof useCommand<AnalyticsMuscles>>;

/** Рівні карти: тепло, «відновлюється» (крім огляду 4 тижнів) — штрихування. */
export function mapLevels(data: AnalyticsMuscles): MuscleLevels {
  const out: MuscleLevels = {};
  for (const m of data.muscles) {
    out[m.muscle] = data.range !== "4w" && m.recovering ? "r" : m.heat;
  }
  return out;
}

export function stateOf(m: MuscleRow, data: AnalyticsMuscles): TargetState {
  if (data.range !== "4w" && m.recovering) return "recovering";
  if (m.sets <= 0) return "none";
  if (data.range === "recovery") return "low";
  if (m.sets < data.target.min) return "low";
  return m.sets > data.target.max ? "over" : "target";
}

const STATE_KEY: Record<TargetState, MessageKey> = {
  none: "mu.state.none",
  low: "mu.state.low",
  target: "mu.state.target",
  over: "mu.state.over",
  recovering: "mu.state.recovering",
};

export function useMuscleLabel() {
  const { t } = useI18n();
  return (m: MuscleGroup) => capitalize(t(`muscle.${m}` as MessageKey));
}

/** Карта спереду й ззаду з легендою і sr-only таблицею «мʼяз — підходи — стан». */
export function MuscleMapCard({
  q,
  title,
  aside,
  selected,
  onSelect,
  width = 140,
}: {
  q: MusclesQ;
  title?: string;
  aside?: string;
  selected?: MuscleGroup | null;
  onSelect?: (m: MuscleGroup) => void;
  width?: number;
}) {
  const { t, locale } = useI18n();
  const label = useMuscleLabel();
  if (q.status === "error") {
    return <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />;
  }
  if (!q.data) return <Skeleton className="h-96 rounded-xl" />;
  const data = q.data;
  const levels = mapLevels(data);
  const legend: [string, string][] = [
    ["bg-(--sp-muscle-0)", t("mu.legend.none")],
    ["bg-(--c-heat-2)", t("mu.legend.partial")],
    ["bg-(--c-heat-4)", t("mu.legend.target")],
    ...(data.range !== "4w"
      ? ([["bg-recovering", t("mu.legend.recovering")]] as [string, string][])
      : []),
  ];
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-surface p-5">
      {title && (
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="t-title-lg">{title}</h2>
          {aside && <span className="t-body-md text-on-surface-variant">{aside}</span>}
        </div>
      )}
      <div className="flex justify-center gap-6">
        {(["front", "back"] as const).map((view) => (
          <figure key={view} className="m-0 flex flex-col items-center gap-2">
            <BodyMap
              view={view}
              levels={levels}
              width={width}
              label={t("mu.mapAria", { view: t(view === "front" ? "mu.front" : "mu.back") })}
              onSelect={onSelect ? (m) => onSelect(m as MuscleGroup) : undefined}
              selected={selected}
            />
            <MetaLabel>{t(view === "front" ? "mu.front" : "mu.back")}</MetaLabel>
          </figure>
        ))}
      </div>
      <div className="bodymap flex flex-wrap justify-center gap-x-4 gap-y-1 t-body-md text-on-surface-variant">
        {legend.map(([cls, text]) => (
          <span key={text} className="inline-flex items-center gap-1.5">
            <span className={cn("size-3 rounded-[3px]", cls)} />
            {text}
          </span>
        ))}
      </div>
      <SrTable
        caption={t("mu.table")}
        head={[t("mu.muscle"), t("mu.sets"), t("mu.state")]}
        rows={data.muscles.map((m) => [
          label(m.muscle),
          num(m.sets, locale, 1),
          t(STATE_KEY[stateOf(m, data)]),
        ])}
      />
    </section>
  );
}

/** Порядок смуг: основні групи (як у макеті), далі решта з підходами. */
const BAR_ORDER: MuscleGroup[] = [
  "chest",
  "lats",
  "delts",
  "quads",
  "hamstrings",
  "glutes",
  "biceps",
  "triceps",
  "calves",
  "abs",
];

/** «Підходи на тиждень» — смуги проти цілі; рядок — кнопка деталей мʼяза. */
export function MuscleBars({
  q,
  onSelect,
  selected,
  limit,
}: {
  q: MusclesQ;
  onSelect?: (m: MuscleGroup) => void;
  selected?: MuscleGroup | null;
  limit?: number;
}) {
  const { t, locale } = useI18n();
  const label = useMuscleLabel();
  if (q.status === "error") return null;
  if (!q.data) return <Skeleton className="h-64 rounded-xl" />;
  const data = q.data;
  const recovery = data.range === "recovery";
  const extra = MUSCLE_GROUPS.filter(
    (m) =>
      !BAR_ORDER.includes(m) &&
      m !== "obliques" &&
      (data.muscles.find((x) => x.muscle === m)?.sets ?? 0) > 0,
  );
  const rows: TargetRow[] = [...BAR_ORDER, ...extra]
    .map((id) => data.muscles.find((m) => m.muscle === id))
    .filter((m): m is MuscleRow => Boolean(m))
    .slice(0, limit)
    .map((m) => {
      const state = stateOf(m, data);
      return {
        id: m.muscle,
        label: label(m.muscle),
        value: m.sets,
        valueText: num(m.sets, locale, 1),
        state,
        stateLabel: t(STATE_KEY[state]),
      };
    });
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <MetaLabel>{t(recovery ? "mu.setsIn48" : "mu.setsPerWeek")}</MetaLabel>
        <MetaLabel>
          {recovery
            ? t("mu.threshold", { n: data.recoveryThreshold })
            : t("mu.target", { min: data.target.min, max: data.target.max })}
        </MetaLabel>
      </div>
      <TargetBars
        rows={rows}
        min={recovery ? data.recoveryThreshold / 2 : data.target.min}
        max={recovery ? data.recoveryThreshold : data.target.max}
        onSelect={onSelect ? (id) => onSelect(id as MuscleGroup) : undefined}
        selected={selected}
      />
    </section>
  );
}

/** «Відстають»: основні групи нижче мінімуму цілі за тиждень. */
export function Lagging({ q, onSelect }: { q: MusclesQ; onSelect: (m: MuscleGroup) => void }) {
  const { t } = useI18n();
  const label = useMuscleLabel();
  if (!q.data) return null;
  const lagging = q.data.lagging.filter((m) => TRACKED_MUSCLES.includes(m));
  return (
    <section className="flex flex-col gap-3">
      <MetaLabel>{t("mu.lagging")}</MetaLabel>
      {lagging.length === 0 ? (
        <p className="t-body-md text-on-surface-variant">{t("mu.lagging.none")}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {lagging.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onSelect(m)}
              className="inline-flex h-9 touch:h-11 items-center rounded-full border border-outline-variant px-4 t-label-lg text-on-surface transition-state hover:bg-surface-high"
            >
              {label(m)}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** Шторка мʼяза: що навантажило за період і куди піти, щоб додати вправу. */
export function MuscleSheet({
  data,
  muscle,
  onClose,
}: {
  data: AnalyticsMuscles | undefined;
  muscle: MuscleGroup | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const label = useMuscleLabel();
  const row = muscle ? data?.muscles.find((m) => m.muscle === muscle) : undefined;
  return (
    <Sheet
      open={muscle !== null}
      onOpenChange={(o) => !o && onClose()}
      title={muscle ? label(muscle) : ""}
      description={
        row && data
          ? `${t("mu.setsN", { n: num(row.sets, locale, 1) })} · ${t(STATE_KEY[stateOf(row, data)])}`
          : undefined
      }
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-4">
        <MetaLabel>{t("mu.exercises")}</MetaLabel>
        {!row || row.exercises.length === 0 ? (
          <p className="t-body-md text-on-surface-variant">{t("mu.exercises.none")}</p>
        ) : (
          <ul className="flex flex-col">
            {row.exercises.map((e) => (
              <li key={e.key}>
                <a
                  href={href({ tab: "exercises", key: e.key })}
                  onClick={onClose}
                  className="flex min-h-12 items-center justify-between gap-3 rounded-md px-2 transition-state hover:bg-surface-high"
                >
                  <span className="t-body-lg truncate">{ex(e, e.key)}</span>
                  <span className="t-body-md shrink-0 tabular-nums text-on-surface-variant">
                    {t("mu.setsN", { n: num(e.sets, locale, 1) })}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
        <p className="t-body-md text-on-surface-variant">{t("mu.addHint")}</p>
        {muscle && (
          <Button
            variant="secondary"
            icon="menu_book"
            className="self-start"
            onClick={() => {
              onClose();
              go({ tab: "exercises", muscle });
            }}
          >
            {t("mu.find")}
          </Button>
        )}
      </div>
    </Sheet>
  );
}
