import type { SubBadge, SubMonth, SubRow } from "@study/finance-module";
import {
  Button,
  cn,
  EmptyState,
  Icon,
  IconButton,
  ScreenShell,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { catBg, materialIcon } from "../../shared/category";
import { useCommand } from "../../shared/data";
import { dayShort, money, shiftMonth, todayLocal, wholeMoney } from "../../shared/format";
import { monthGrid } from "../../shared/subForm";
import { ErrorCard, Fab, MonthSwitcher, NoticeBar, Section } from "../../shared/ui";
import { periodLabel } from "./period";
import { SubDetails } from "./SubDetails";
import { SubSheet, type SubSheetTarget } from "./SubSheet";

export function SubsScreen() {
  const { t } = useI18n();
  const layout = useLayoutClass();
  const thisMonth = todayLocal().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [day, setDay] = useState<string | null>(null);
  const [target, setTarget] = useState<SubSheetTarget | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useCommand<SubMonth>("finance.sub.month", { month });
  const compact = layout === "compact";
  const expanded = layout === "expanded";

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  const changeMonth = (m: string) => {
    setMonth(m);
    setDay(null);
  };
  const close = useCallback(() => setTarget(null), []);
  const showNotice = useCallback((text: string) => {
    setTimeout(() => setNotice(text), 350);
  }, []);

  const add = () => setTarget({ mode: "new" });
  const switcher = (
    <MonthSwitcher
      month={month}
      onChange={changeMonth}
      max={shiftMonth(thisMonth, 12)}
      className={compact ? "w-full justify-between" : undefined}
    />
  );

  let body: ReactNode;
  if (q.status === "error") {
    body = <ErrorCard title={t("subs.error")} message={q.message} onRetry={q.retry} />;
  } else if (!q.data) {
    body = <SubsSkeleton two={!compact} />;
  } else if (q.data.rows.length === 0) {
    body = (
      <EmptyState
        icon="autorenew"
        title={t("subs.empty.title")}
        description={t("subs.empty.description")}
        action={
          <Button variant="primary" icon="add" onClick={add}>
            {t("subs.empty.action")}
          </Button>
        }
      />
    );
  } else {
    const data = q.data;
    const summary = <Summary data={data} />;
    const calendar = (
      <div className="flex flex-col gap-2">
        {switcher}
        <Calendar data={data} selected={day} onSelect={(d) => setDay(d === day ? null : d)} />
      </div>
    );
    const list = (
      <SubList
        data={data}
        day={day}
        onClearDay={() => setDay(null)}
        selected={expanded ? selected : null}
        onOpen={expanded ? setSelected : (id) => setTarget({ mode: "edit", id })}
      />
    );
    const note = (
      <p className="t-body-md flex items-start gap-3 rounded-lg bg-surface px-4 py-3 text-on-surface-variant">
        <Icon name="notifications" size={20} className="mt-0.5 shrink-0" />
        <span>{t("subs.remind")}</span>
      </p>
    );
    if (compact) {
      body = (
        // Нижній відступ — щоб «+» не накривав останній рядок.
        <div className="flex flex-col gap-5 pb-20">
          {summary}
          {calendar}
          {list}
          {note}
        </div>
      );
    } else if (expanded) {
      body = (
        <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,4fr)] items-start gap-6">
          <section className="flex flex-col gap-5 rounded-xl bg-surface p-5">
            {summary}
            {calendar}
          </section>
          <section className="flex flex-col gap-4 rounded-xl bg-surface p-5">
            {list}
            {note}
          </section>
        </div>
      );
    } else {
      body = (
        <div className="grid grid-cols-2 items-start gap-6">
          <div className="flex flex-col gap-4">
            {summary}
            {calendar}
          </div>
          <div className="flex flex-col gap-4">
            {list}
            {note}
          </div>
        </div>
      );
    }
  }

  return (
    <>
      <ScreenShell
        header={{
          title: t("subs.title"),
          large: true,
          actions: compact ? undefined : (
            <IconButton icon="add" label={t("subs.add")} onClick={add} />
          ),
        }}
        primary={body}
        tertiary={
          expanded && q.data && q.data.rows.length > 0 ? (
            <SubDetails
              row={q.data.rows.find((r) => r.id === selected)}
              data={q.data}
              onEdit={(id) => setTarget({ mode: "edit", id })}
              onNotice={setNotice}
            />
          ) : undefined
        }
      />
      {compact && <Fab label={t("subs.add")} onClick={add} raised />}
      <SubSheet target={target} onClose={close} onNotice={showNotice} />
      <NoticeBar text={target ? null : notice} />
    </>
  );
}

function SubsSkeleton({ two }: { two: boolean }) {
  const left = (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-4 w-56" />
      <Skeleton className="h-64" />
    </div>
  );
  const right = (
    <div className="flex flex-col gap-2">
      {[0, 1, 2, 3, 4].map((i) => (
        <Skeleton key={i} className="h-14" />
      ))}
    </div>
  );
  return (
    <div aria-busy className={cn("gap-6", two ? "grid grid-cols-2" : "flex flex-col")}>
      {left}
      {right}
    </div>
  );
}

function Summary({ data }: { data: SubMonth }) {
  const { t } = useI18n();
  const base = data.baseCurrency;
  return (
    <div className="flex flex-col gap-1">
      <span className="t-label-sm text-on-surface-muted">{t("subs.monthly")}</span>
      <span className="t-amount">
        {t("subs.approx", { amount: wholeMoney(data.monthlyMinor, base) })}
      </span>
      <span className="t-body-md tabular-nums text-on-surface-variant">
        {t("subs.yearly", { amount: wholeMoney(data.yearlyMinor, base), count: data.count })}
      </span>
      {data.unconverted > 0 && (
        <span className="t-body-md text-on-surface-muted">
          {t("subs.unconverted", { count: data.unconverted })}
        </span>
      )}
    </div>
  );
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

const weekdayNames = (locale: "uk" | "en") => {
  const f = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "uk-UA", {
    weekday: "short",
    timeZone: "UTC",
  });
  // 2026-11-30 — понеділок.
  return Array.from({ length: 7 }, (_, i) =>
    capitalize(f.format(new Date(Date.UTC(2026, 10, 30 + i, 12))).replace(/\.$/, "")),
  );
};

/** Перший день місяця — у стовпчик свого дня тижня (класи повністю, щоб Tailwind їх бачив). */
const COL_START = [
  "col-start-1",
  "col-start-2",
  "col-start-3",
  "col-start-4",
  "col-start-5",
  "col-start-6",
  "col-start-7",
];

function Calendar({
  data,
  selected,
  onSelect,
}: {
  data: SubMonth;
  selected: string | null;
  onSelect(date: string): void;
}) {
  const { t, locale } = useI18n();
  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const cells = monthGrid(data.month);
  const days = cells.filter((d): d is string => d !== null);
  const lead = cells.length - days.length;
  return (
    <section aria-label={t("subs.calendar")} className="grid grid-cols-7 gap-y-1 text-center">
      {weekdayNames(locale).map((w) => (
        <span key={w} aria-hidden className="t-label-sm pb-1 normal-case text-on-surface-muted">
          {w}
        </span>
      ))}
      {days.map((date, i) => {
        const info = byDate.get(date);
        const isToday = date === data.today;
        const on = selected === date;
        const label = [
          info
            ? t("subs.calendar.day", { date: dayShort(date, locale), count: info.count })
            : dayShort(date, locale),
          isToday ? t("subs.calendar.today") : null,
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <button
            key={date}
            type="button"
            aria-pressed={on}
            aria-label={label}
            aria-current={isToday ? "date" : undefined}
            onClick={() => onSelect(date)}
            className={cn(
              "flex h-11 flex-col items-center justify-center gap-0.5 rounded-md transition-state hover:bg-surface-high",
              i === 0 && COL_START[lead],
            )}
          >
            <span
              className={cn(
                "flex size-8 items-center justify-center rounded-full t-body-md tabular-nums",
                isToday
                  ? "bg-on-surface font-semibold text-bg"
                  : info
                    ? "font-semibold text-on-surface"
                    : "text-on-surface-variant",
                on && "ring-2 ring-accent",
              )}
            >
              {Number(date.slice(8))}
            </span>
            <span className={cn("size-1.5 rounded-full", info ? "bg-accent" : "bg-transparent")} />
          </button>
        );
      })}
    </section>
  );
}

function Badge({ row }: { row: SubRow }) {
  const { t, locale } = useI18n();
  const text: Record<SubBadge, string> = {
    today: t("subs.badge.today"),
    tomorrow: t("subs.badge.tomorrow"),
    overdue: t("subs.badge.overdue"),
    paused: t("subs.badge.paused"),
    date: dayShort(row.nextChargeOn, locale),
  };
  return (
    <span
      className={cn(
        "t-label-sm rounded-full px-2 py-0.5 normal-case",
        row.badge === "today"
          ? "bg-accent-container text-accent"
          : row.badge === "overdue"
            ? "bg-surface-high text-danger"
            : row.badge === "tomorrow"
              ? "bg-surface-high text-on-surface"
              : "bg-surface-high text-on-surface-variant",
      )}
    >
      {text[row.badge]}
    </span>
  );
}

function SubList({
  data,
  day,
  onClearDay,
  selected,
  onOpen,
}: {
  data: SubMonth;
  day: string | null;
  selected: string | null;
  onClearDay(): void;
  onOpen(id: string): void;
}) {
  const { t, locale } = useI18n();
  const rows = day ? data.rows.filter((r) => r.dates.includes(day)) : data.rows;
  return (
    <Section
      title={day ? t("subs.list.day", { date: dayShort(day, locale) }) : t("subs.list")}
      action={
        day ? (
          <button
            type="button"
            onClick={onClearDay}
            className="t-label-lg text-accent hover:underline"
          >
            {t("subs.list.day.clear")}
          </button>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <p className="t-body-md py-4 text-on-surface-muted">{t("subs.list.day.empty")}</p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((r) => (
            <li key={r.id}>
              <SubRowButton
                row={r}
                base={data.baseCurrency}
                selected={selected === r.id}
                onOpen={() => onOpen(r.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function SubRowButton({
  row,
  base,
  selected,
  onOpen,
}: {
  row: SubRow;
  base: string;
  selected: boolean;
  onOpen(): void;
}) {
  const { t } = useI18n();
  const foreign = row.currency !== base;
  const sub = [
    row.accountName,
    foreign ? money(row.amountMinor, row.currency) : null,
    periodLabel(t, row.period, row.every),
  ]
    .filter(Boolean)
    .join(" · ");
  const value =
    row.baseAmountMinor !== null
      ? money(row.baseAmountMinor, base)
      : money(row.amountMinor, row.currency);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-md px-1 py-2 text-left transition-state hover:bg-surface-high",
        selected && "bg-surface-high",
        !row.active && "opacity-60",
      )}
    >
      <span className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-high text-on-surface-variant">
        <Icon name={materialIcon(row.category?.icon, "autorenew")} size={18} />
        <span
          className={cn(
            "absolute top-0 right-0 size-2.5 rounded-full ring-2 ring-bg",
            catBg(row.category?.colorSlot),
          )}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-label-lg truncate">{row.title}</span>
        <span className="t-body-md truncate text-on-surface-variant">{sub}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5">
        <span className="t-label-lg tabular-nums">{value}</span>
        <Badge row={row} />
      </span>
    </button>
  );
}
