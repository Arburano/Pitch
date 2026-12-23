import { cn, Icon } from "@study/ui";
import { useState } from "react";
import { useI18n } from "../i18n";
import { formatMinutes, parseMinutes } from "./timer";
import { ActionButton } from "./ui";

const ESTIMATES = [15, 30, 60, 90];

/** Оцінка часу задачі: 15 / 30 / 60 / 90 хв або своя. Повторний натиск за `clearable` знімає її. */
export function EstimateField({
  value,
  onChange,
  disabled = false,
  clearable = false,
}: {
  value: number | null;
  onChange(min: number | null): void;
  disabled?: boolean;
  clearable?: boolean;
}) {
  const { t } = useI18n();
  const [own, setOwn] = useState(false);
  const [text, setText] = useState("");
  const custom = value !== null && !ESTIMATES.includes(value);
  const save = () => {
    const m = parseMinutes(text, 1440);
    if (!m) return;
    onChange(m);
    setOwn(false);
    setText("");
  };
  const chip = (on: boolean) =>
    cn(
      "t-label inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 font-medium whitespace-nowrap transition-state disabled:opacity-50 touch:h-11",
      on
        ? "bg-accent-container text-accent"
        : "bg-surface-high text-on-surface hover:bg-surface-highest",
    );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {ESTIMATES.map((m) => {
          const on = value === m;
          return (
            <button
              key={m}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => onChange(on && clearable ? null : m)}
              className={chip(on)}
            >
              {on && <Icon name="check" size={16} />}
              {t("time.min", { n: m })}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={custom}
          aria-expanded={own}
          disabled={disabled}
          onClick={() => (custom && clearable ? onChange(null) : setOwn((v) => !v))}
          className={chip(custom)}
        >
          {custom && <Icon name="check" size={16} />}
          {custom ? formatMinutes(value, t) : t("plan.menu.own")}
        </button>
      </div>
      {own && (
        <div className="flex items-center gap-2">
          <input
            inputMode="numeric"
            value={text}
            aria-label={t("plan.menu.ownEstimate")}
            placeholder={t("plan.menu.ownEstimate")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              // Поле стоїть і всередині форми задачі: Enter не повинен її зберегти.
              e.preventDefault();
              save();
            }}
            className="t-body h-10 w-40 rounded-xl bg-bg px-3 outline-none placeholder:text-on-surface-muted focus:ring-accent touch:h-11"
          />
          <ActionButton tone="outline" disabled={disabled || !text.trim()} onClick={save}>
            {t("plan.menu.set")}
          </ActionButton>
        </div>
      )}
    </div>
  );
}
