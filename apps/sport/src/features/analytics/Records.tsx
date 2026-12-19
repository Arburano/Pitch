import {
  type AnalyticsRange,
  addDays,
  PR_KINDS,
  type PrKind,
  type PrRow,
} from "@study/sport-module";
import { Button, EmptyState, MetaLabel, Skeleton } from "@study/ui";
import { href } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { useCommand } from "../../shared/data";
import { dayMonth, monthTitle, todayLocal } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import { usePrText } from "../../shared/prs";
import { ChoiceChips, ErrorCard, IconTile, useStoredChoice, useWeight } from "../../shared/ui";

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
    <li>
      <a
        href={href({ tab: "exercises", key: pr.exerciseKey })}
        className="flex min-h-16 items-center gap-4 rounded-md py-2 transition-state hover:bg-surface"
      >
        <IconTile icon="trophy" accent={fresh} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-title-md truncate">{ex(pr, pr.exerciseKey)}</span>
          <span className="t-body-md truncate text-on-surface-variant">
            {[...what.filter(Boolean), dayMonth(pr.date, locale)].join(" · ")}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className="t-title-md tabular-nums">{text.value(pr)}</span>
          <span className="t-body-md tabular-nums text-accent">{text.diff(pr)}</span>
        </span>
      </a>
    </li>
  );
}

/** Рекорди, згруповані за місяцями; акцент — рекорди за останні 30 днів. */
export function RecordsList({
  q,
  limit,
}: {
  q: ReturnType<typeof useCommand<PrList>>;
  limit?: number;
}) {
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
  const items = q.data.items.slice(0, limit);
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
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <section key={g.month} className="flex flex-col gap-1">
          <MetaLabel>{monthTitle(`${g.month}-01`, locale, today.slice(0, 4))}</MetaLabel>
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

/** Короткий список рекордів для правої колонки ПК. */
export function RecordsAside({ range }: { range: AnalyticsRange }) {
  const { t } = useI18n();
  const q = useCommand<PrList>("sport.analytics.prs", { range, kind: "all" });
  return (
    <section className="flex flex-col gap-3 rounded-xl bg-surface p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="t-title-lg">{t("rec.title")}</h2>
        {q.data && (
          <span className="t-body-md text-on-surface-variant">
            {t("rec.count", { n: q.data.total, range: t(`an.range.${range}.for` as MessageKey) })}
          </span>
        )}
      </div>
      <RecordsList q={q} limit={8} />
      {(q.data?.total ?? 0) > 8 && (
        <Button
          variant="ghost"
          className="self-start"
          onClick={() => {
            location.hash = href({ tab: "analytics", view: "records" });
          }}
        >
          {t("an.prs.open")}
        </Button>
      )}
    </section>
  );
}
