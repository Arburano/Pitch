import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { cn, Sheet } from "@study/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n";
import {
  addMonths,
  calendarGrid,
  canGoBack,
  canGoForward,
  dayKeyOf,
  edgeEnabledDay,
  firstWeekdayOf,
  initialMonth,
  monthBounds,
  monthOf,
  nextEnabledDay,
  parseDay,
} from "../../shared/calendar";

const capitalize = (s: string) => (s === "" ? s : s[0]?.toUpperCase() + s.slice(1));

/** Місячний календар у шторці: день із записами обирається, решта неактивні. */
export function ItemCalendar({
  open,
  onOpenChange,
  counts,
  today,
  selected,
  onPick,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  counts: Record<string, number>;
  today: string;
  selected: string | null;
  onPick(day: string): void;
}) {
  const { t } = useI18n();
  // Повернути фокус на кнопку, що відкрила шторку.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    return () => opener?.focus();
  }, [open]);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("inbox.calendar")}
      closeLabel={t("common.close")}
    >
      {open && <Month counts={counts} today={today} selected={selected} onPick={onPick} />}
    </Sheet>
  );
}

function Month({
  counts,
  today,
  selected,
  onPick,
}: {
  counts: Record<string, number>;
  today: string;
  selected: string | null;
  onPick(day: string): void;
}) {
  const { t, locale } = useI18n();
  const { first, last } = useMemo(() => monthBounds(Object.keys(counts), today), [counts, today]);
  const [month, setMonth] = useState(() => initialMonth(today, selected));
  const [focus, setFocus] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const { y, m } = parseDay(`${month}-01`);
  const data = calendarGrid(y, m, firstWeekdayOf(locale), counts);

  const title = capitalize(
    new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(y, m - 1, 1)),
    ),
  );
  const weekdays = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
    // 2026-12-06 — неділя.
    return Array.from({ length: 7 }, (_, i) =>
      fmt.format(new Date(Date.UTC(2026, 11, 6 + ((firstWeekdayOf(locale) + i) % 7)))),
    );
  }, [locale]);

  // Після відкриття фокус одразу в сітку (на день з tabIndex=0).
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (focus) grid.current?.querySelector<HTMLElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus]);

  const go = (next: string | null) => {
    if (!next) return;
    setMonth(monthOf(next));
    setFocus(next);
  };
  const onKey = (e: React.KeyboardEvent, key: string) => {
    const step: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const delta = step[e.key];
    if (delta !== undefined) go(nextEnabledDay(counts, key, delta, first, last));
    else if (e.key === "Home") go(edgeEnabledDay(counts, month, false));
    else if (e.key === "End") go(edgeEnabledDay(counts, month, true));
    else return;
    e.preventDefault();
  };

  const cells: (string | null)[] = [
    ...Array.from({ length: data.leading }, () => null),
    ...Array.from({ length: data.daysInMonth }, (_, i) => dayKeyOf(y, m, i + 1)),
  ];
  const inMonth = (k: string | null) => (k && monthOf(k) === month ? k : null);
  const tabStop =
    inMonth(focus) ??
    inMonth(selected) ??
    inMonth(today) ??
    edgeEnabledDay(counts, month, false) ??
    dayKeyOf(y, m, 1);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="t-headline text-on-surface">{title}</h3>
          <p className="t-meta text-on-surface-muted">
            {t("inbox.calendar.count", { count: data.monthTotal })}
          </p>
        </div>
        <button
          type="button"
          aria-label={t("inbox.calendar.prev")}
          disabled={!canGoBack(month, first)}
          onClick={() => setMonth(addMonths(month, -1))}
          className="flex size-11 items-center justify-center rounded-full text-on-surface transition-state hover:bg-surface-high disabled:opacity-30"
        >
          <CaretLeft size={24} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={t("inbox.calendar.next")}
          disabled={!canGoForward(month, last)}
          onClick={() => setMonth(addMonths(month, 1))}
          className="flex size-11 items-center justify-center rounded-full text-on-surface transition-state hover:bg-surface-high disabled:opacity-30"
        >
          <CaretRight size={24} aria-hidden />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center" aria-hidden>
        {weekdays.map((w, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: ініціали можуть повторюватись
          <span key={i} className="t-meta text-on-surface-muted">
            {w}
          </span>
        ))}
      </div>
      <div ref={grid} className="grid grid-cols-7 gap-y-1 motion-safe:transition-opacity">
        {cells.map((key, i) => {
          if (!key) return <span key={`pad${i.toString()}`} />;
          const n = data.nonZeroDays[key] ?? 0;
          const isToday = key === today;
          const isSelected = key === selected;
          return (
            <button
              key={key}
              type="button"
              data-day={key}
              aria-disabled={n === 0}
              tabIndex={key === tabStop ? 0 : -1}
              aria-label={`${parseDay(key).d}, ${t("inbox.calendar.count", { count: n })}`}
              aria-pressed={isSelected}
              onClick={() => n > 0 && onPick(key)}
              onKeyDown={(e) => onKey(e, key)}
              className={cn(
                "relative mx-auto flex size-11 flex-col items-center justify-center rounded-full transition-state",
                n > 0
                  ? "t-label text-on-surface hover:bg-surface-high"
                  : "t-label text-on-surface-muted",
                isToday && !isSelected && "border border-outline",
                isSelected && "bg-primary text-on-primary hover:bg-primary",
              )}
            >
              {parseDay(key).d}
              {n > 0 && (
                <span
                  aria-hidden
                  className={cn(
                    "absolute bottom-1.5 size-1 rounded-full",
                    isSelected ? "bg-on-primary" : "bg-on-surface",
                  )}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
