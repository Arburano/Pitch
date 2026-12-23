import type { Levels } from "@study/body3d/view";
import {
  type AnalyticsMuscles,
  MUSCLE_GROUPS,
  type MuscleGroup,
  type MuscleRow,
  TRACKED_MUSCLES,
} from "@study/sport-module";
import { Button, cn, Sheet, Skeleton } from "@study/ui";
import { useMemo } from "react";
import { go, href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { SrTable, TargetBars, type TargetRow, type TargetState } from "../../shared/charts";
import type { useCommand } from "../../shared/data";
import { type Callout, FigurePair } from "../../shared/Figure";
import { capitalize, num } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import { Line } from "../../shared/studio";
import { BigButton, Section } from "../../shared/ui";

type MusclesQ = ReturnType<typeof useCommand<AnalyticsMuscles>>;

function mapLevels(data: AnalyticsMuscles): Levels {
  const out: Levels = {};
  for (const m of data.muscles) out[m.muscle] = m.heat;
  return out;
}

function stateOf(m: MuscleRow, data: AnalyticsMuscles): TargetState {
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

function useMuscleLabel() {
  const { t } = useI18n();
  return (m: MuscleGroup) => capitalize(t(`muscle.${m}` as MessageKey));
}

/** Числа біля фігури: найбільше навантажені й найслабші основні групи. */
function calloutsOf(data: AnalyticsMuscles, text: (v: number) => string): Callout[] {
  const rows = data.muscles
    .filter((m) => m.sets > 0 && TRACKED_MUSCLES.includes(m.muscle))
    .sort((a, b) => b.sets - a.sets);
  return rows.map((m) => ({ muscle: m.muscle, value: text(m.sets) }));
}

/** Пара фігур із теплом за підходами, виноски й sr-only таблиця «м'яз — підходи — стан». */
export function MuscleFigure({ q, onSelect }: { q: MusclesQ; onSelect: (m: MuscleGroup) => void }) {
  const { t, locale } = useI18n();
  const label = useMuscleLabel();
  const levels = useMemo(() => (q.data ? mapLevels(q.data) : {}), [q.data]);
  const data = q.data;
  return (
    <>
      <FigurePair
        levels={levels}
        callouts={data ? calloutsOf(data, (v) => num(v, locale, 1)) : []}
        label={t("mu.mapAria")}
        onSelect={onSelect}
      />
      {data && (
        <SrTable
          caption={t("mu.table")}
          head={[t("mu.muscle"), t("mu.sets"), t("mu.state")]}
          rows={data.muscles.map((m) => [
            label(m.muscle),
            num(m.sets, locale, 1),
            t(STATE_KEY[stateOf(m, data)]),
          ])}
        />
      )}
    </>
  );
}

const HEAT = [
  "bg-(--c-heat-empty)",
  "bg-(--c-heat-1)",
  "bg-(--c-heat-2)",
  "bg-(--c-heat-3)",
  "bg-(--c-heat-4)",
];

/** Шкала кольору м'язів. */
export function HeatLegend({ from, to }: { from: string; to: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex h-2.5 overflow-hidden rounded-full">
        {HEAT.map((c) => (
          <span key={c} className={cn("flex-1", c)} />
        ))}
      </div>
      <div className="t-body-md flex justify-between text-on-surface-variant">
        <span>{from}</span>
        <span>{to}</span>
      </div>
    </div>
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
}: {
  q: MusclesQ;
  onSelect?: (m: MuscleGroup) => void;
  selected?: MuscleGroup | null;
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
    <Section title={t(recovery ? "mu.setsIn48" : "mu.setsPerWeek")}>
      <p className="t-body-md text-on-surface-variant">
        {recovery
          ? t("mu.threshold", { n: data.recoveryThreshold })
          : t("mu.target", { min: data.target.min, max: data.target.max })}
      </p>
      <TargetBars
        rows={rows}
        min={recovery ? data.recoveryThreshold / 2 : data.target.min}
        max={recovery ? data.recoveryThreshold : data.target.max}
        onSelect={onSelect ? (id) => onSelect(id as MuscleGroup) : undefined}
        selected={selected}
      />
    </Section>
  );
}

/** Кому бракує підходів: одним реченням і кнопка до вправ на найслабший м'яз. */
export function Lagging({ q }: { q: MusclesQ }) {
  const { t } = useI18n();
  if (!q.data) return null;
  const lagging = q.data.lagging.filter((m) => TRACKED_MUSCLES.includes(m)).slice(0, 3);
  const first = lagging[0];
  if (!first) return <p className="t-headline-md">{t("mu.lagging.none")}</p>;
  const names = lagging.map((m) => t(`muscle.${m}` as MessageKey));
  const list =
    names.length > 1
      ? `${names.slice(0, -1).join(", ")} ${t("common.and")} ${names.at(-1)}`
      : names[0];
  return (
    <div className="flex flex-col gap-4">
      <p className="t-headline-md">{t("mu.lagging", { list: list ?? "" })}</p>
      <BigButton onClick={() => go({ tab: "exercises", muscle: first })}>{t("mu.pick")}</BigButton>
    </div>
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
          ? `${t("mu.setsN", { n: num(row.sets, locale, 1) })}, ${t(STATE_KEY[stateOf(row, data)])}`
          : undefined
      }
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-4">
        <h3 className="t-title-md">{t("mu.exercises")}</h3>
        {!row || row.exercises.length === 0 ? (
          <p className="t-body-md text-on-surface-variant">{t("mu.exercises.none")}</p>
        ) : (
          <ul className="flex flex-col">
            {row.exercises.map((e) => (
              <Line
                key={e.key}
                href={href({ tab: "exercises", key: e.key })}
                title={ex(e, e.key)}
                value={num(e.sets, locale, 1)}
              />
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
