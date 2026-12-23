import { addDays, PR_KINDS, type PrKind, type PrRow } from "@study/sport-module";
import { EmptyState, Skeleton } from "@study/ui";
import { href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import type { useCommand } from "../../shared/data";
import { dayMonth, monthTitle, todayLocal } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import { usePrText } from "../../shared/prs";
import { Line } from "../../shared/studio";
import { ChoiceChips, ErrorCard, useStoredChoice, useWeight } from "../../shared/ui";

export interface PrList {
  total: number;
  items: PrRow[];
}

type Kind = "all" | PrKind;

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const KINDS: readonly Kind[] = ["all", ...PR_KINDS];

/** Фільтр виду рекорду (екран 20). */
export function usePrKind() {
  return useStoredChoice<Kind>("sport.analytics.prKind", KINDS, "all");
}

export function PrKindChips({ value, onChange }: { value: Kind; onChange: (k: Kind) => void }) {
  const { t } = useI18n();
  return (
    <ChoiceChips
      label={t("rec.filter")}
      value={value}
      onChange={onChange}
      options={KINDS.map((k) => ({ value: k, label: t(`rec.${k}` as MessageKey) }))}
    />
  );
}

/** Рядок рекорду: вправа, вид і підхід, дата; значення й приріст. */
function PrItem({ pr, fresh }: { pr: PrRow; fresh: boolean }) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const { w, unitLabel } = useWeight();
  const text = usePrText();
  const set = pr.set;
  const setText = set
    ? `${w(set.loadG)} × ${set.reps ?? "–"}${set.rir !== null ? ` @ RIR ${set.rir}` : ""}`
    : "";
  const what =
    pr.kind === "e1rm"
      ? [t("rec.e1rm"), setText]
      : pr.kind === "load"
        ? [t("rec.load").toLowerCase(), setText]
        : pr.kind === "reps"
          ? [
              set && (set.loadG ?? 0) === 0
                ? t("rec.repsBw")
                : lowerFirst(
                    t("pr.repsWith", { load: `${w(pr.loadG ?? set?.loadG ?? 0)} ${unitLabel}` }),
                  ),
            ]
          : [t("rec.volumeLine")];
  return (
    <Line
      href={href({ tab: "exercises", key: pr.exerciseKey })}
      title={ex(pr, pr.exerciseKey)}
      sub={[...what.filter(Boolean), dayMonth(pr.date, locale)].join(", ")}
      value={
        <>
          <span className="flex items-center justify-end gap-2">
            {fresh && <span aria-hidden className="size-2.5 rounded-full bg-load" />}
            {text.value(pr)}
          </span>
          <span className="t-body-md text-on-surface-variant">{text.diff(pr)}</span>
        </>
      }
    />
  );
}

/** Рекорди, згруповані за місяцями; крапка — рекорди за останні 30 днів. */
export function RecordsList({ q }: { q: ReturnType<typeof useCommand<PrList>> }) {
  const { t, locale } = useI18n();
  const today = todayLocal();
  const recent = addDays(today, -30);
  if (q.status === "error") {
    return <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />;
  }
  if (!q.data) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  const items = q.data.items;
  if (items.length === 0) {
    return <EmptyState icon="trophy" title={t("rec.empty")} description={t("rec.empty.text")} />;
  }
  const groups: { month: string; items: PrRow[] }[] = [];
  for (const pr of items) {
    const month = pr.date.slice(0, 7);
    const last = groups.at(-1);
    if (last && last.month === month) last.items.push(pr);
    else groups.push({ month, items: [pr] });
  }
  return (
    <div className="flex flex-col gap-6">
      {groups.map((g) => (
        <section key={g.month} className="flex flex-col gap-1">
          <h2 className="t-headline-md">
            {monthTitle(`${g.month}-01`, locale, today.slice(0, 4))}
          </h2>
          <ul className="flex flex-col">
            {g.items.map((pr) => (
              <PrItem
                key={`${pr.exerciseKey}|${pr.workoutId}|${pr.kind}`}
                pr={pr}
                fresh={pr.date >= recent}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
