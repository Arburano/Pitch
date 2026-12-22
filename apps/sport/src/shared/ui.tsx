import { fromGrams, type SportSettings, type WeightUnit } from "@study/sport-module";
import { Button, type ButtonProps, cn, Icon, MetaLabel } from "@study/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { useCommand } from "./data";
import { num, tonnage, weight } from "./format";

/** Налаштування Sport (одиниці, гриф, диски, таймер). */
export function useSettings() {
  return useCommand<SportSettings>("sport.settings.get", {});
}

/** Форматувальники ваги з одиницями налаштувань і локаллю. */
export function useWeight() {
  const { t, locale } = useI18n();
  const settings = useSettings();
  const unit: WeightUnit = settings.data?.units ?? "kg";
  return {
    unit,
    unitLabel: unit === "kg" ? t("unit.kg") : t("unit.lb"),
    tonLabel: unit === "kg" ? t("unit.t") : t("unit.klb"),
    w: (g: number | null | undefined) => weight(g, unit, locale),
    /** Оцінка (e1RM, сума e1RM): від 100 одиниць — ціле, менше — до десятих. */
    e1: (g: number | null | undefined) => {
      if (g === null || g === undefined) return "–";
      const v = fromGrams(g, unit);
      return num(v, locale, Math.abs(v) >= 100 ? 0 : 1);
    },
    ton: (v: number) => tonnage(v, unit, locale),
  };
}

/** Картка помилки з причиною й «Повторити» (решта екрана доступна). */
export function ErrorCard({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-lg border border-outline-variant bg-surface p-4"
    >
      <div className="flex items-start gap-3">
        <Icon name="error" className="text-danger" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="t-title-md">{title}</p>
          <p className="t-body-md break-words text-on-surface-variant">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button variant="secondary" icon="refresh" className="self-start" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      )}
    </div>
  );
}

/** Головна дія екрана: чорнило на гіпсі, 58px. */
export function BigButton({
  outline,
  className,
  ...rest
}: Omit<ButtonProps, "variant"> & { outline?: boolean }) {
  return (
    <Button
      variant={outline ? "outline" : "primary"}
      className={cn(
        "h-(--sp-btn)! rounded-2xl! t-body-lg! font-semibold! whitespace-nowrap",
        outline && "border-[1.5px]! border-outline!",
        className,
      )}
      {...rest}
    />
  );
}

/** Заголовок секції + дія праворуч. */
export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 className="t-headline-md min-w-0">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Плитка числа: «ПІДХОДІВ 21», «ОБСЯГ 7,9 т +5 %». */
export function Tile({
  label,
  value,
  unit,
  caption,
  accent,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  caption?: ReactNode;
  accent?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-surface p-4">
      <MetaLabel className="truncate">{label}</MetaLabel>
      <p className={cn("t-headline-lg tabular-nums", accent && "text-accent")}>
        {value}
        {unit && <span className="t-body-md ml-0.5 text-on-surface-variant">{unit}</span>}
      </p>
      {caption && <p className="t-body-md text-on-surface-variant">{caption}</p>}
    </div>
  );
}

/** Іконка в квадратній плитці (історія, рекорди). */
export function IconTile({ icon, accent }: { icon: string; accent?: boolean }) {
  return (
    <span
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-md",
        accent ? "bg-load text-ink" : "bg-surface-high text-on-surface-variant",
      )}
    >
      <Icon name={icon} filled={accent} />
    </span>
  );
}

/** Степер ± із великим числом (вага, повтори, RIR). */
export function Stepper({
  value,
  caption,
  onDec,
  onInc,
  decLabel,
  incLabel,
  disabled,
  compact,
  wide,
}: {
  value: string;
  caption: string;
  onDec: () => void;
  onInc: () => void;
  decLabel: string;
  incLabel: string;
  disabled?: boolean;
  compact?: boolean;
  /** Більше місця для довгого числа (вага поруч із повторами). */
  wide?: boolean;
}) {
  const btn =
    "flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-high text-on-surface transition-state hover:bg-surface-highest disabled:opacity-40";
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", wide ? "flex-[1.2]" : "flex-1")}>
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          className={btn}
          aria-label={decLabel}
          onClick={onDec}
          disabled={disabled}
        >
          <Icon name="remove" />
        </button>
        <span
          className={cn(
            "min-w-0 text-center tabular-nums",
            compact ? "t-headline-lg" : value.length > 4 ? "t-sp-step-sm" : "t-sp-step",
          )}
        >
          {value}
        </span>
        <button
          type="button"
          className={btn}
          aria-label={incLabel}
          onClick={onInc}
          disabled={disabled}
        >
          <Icon name="add" />
        </button>
      </div>
      <span className="t-body-md text-center text-on-surface-variant">{caption}</span>
    </div>
  );
}

/** Маленька пігулка-бейдж: «4 × 6–8», «RIR 2», «подвійна +2,5». */
export function Pill({
  children,
  accent,
  outline,
}: {
  children: ReactNode;
  accent?: boolean;
  outline?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-full px-2.5 t-body-md tabular-nums",
        accent
          ? "bg-load text-ink"
          : outline
            ? "border border-outline text-on-surface-variant"
            : "bg-surface-high text-on-surface-variant",
      )}
    >
      {children}
    </span>
  );
}

/** Банер рекорду (акцентний трофей). */
export function PrBanner({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex items-center gap-3 rounded-lg bg-accent-soft p-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-load text-ink">
        <Icon name="trophy" filled size={18} />
      </span>
      <p className="t-body-md min-w-0">{children}</p>
    </div>
  );
}

/** Тост унизу екрана. */
export function NoticeBar({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div
      role="status"
      className="t-body-md fixed inset-x-4 bottom-[calc(var(--shell-bottomnav-h)+var(--s-4)+var(--safe-bottom))] z-30 mx-auto max-w-md rounded-md bg-surface-highest px-4 py-3 text-on-surface"
    >
      {text}
    </div>
  );
}

/** Пігулка-перемикач: «4 тижні», «e1RM», «Груди». Вибрана — світла (як у макеті). */
export function ChoiceChip({
  label,
  selected,
  disabled,
  icon,
  onClick,
}: {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  icon?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 touch:h-11 shrink-0 items-center gap-1.5 rounded-full px-4 t-label-lg whitespace-nowrap transition-state disabled:opacity-40",
        selected
          ? "bg-on-surface text-bg"
          : "bg-surface-high text-on-surface-variant hover:text-on-surface",
      )}
    >
      {icon && <Icon name={icon} size={18} />}
      {label}
    </button>
  );
}

/** Рядок пігулок з горизонтальною прокруткою (телефон) — один вибір. */
export function ChoiceChips<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: група перемикачів-пігулок, не fieldset форми
    <div
      role="group"
      aria-label={label}
      className={cn("-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]", className)}
    >
      {options.map((o) => (
        <ChoiceChip
          key={o.value}
          label={o.label}
          selected={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
        />
      ))}
    </div>
  );
}

/** Стан, що переживає перехід між екранами (localStorage), з переліком дозволених значень. */
export function useStoredChoice<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const saved = globalThis.localStorage?.getItem(key);
    return allowed.find((a) => a === saved) ?? fallback;
  });
  const set = (v: T) => {
    globalThis.localStorage?.setItem(key, v);
    setValue(v);
  };
  return [value, set];
}

/** Перемикач-рядок: підпис, підказка і повзунок (стан через aria-checked). */
export function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-12 w-full items-center justify-between gap-4 text-left disabled:opacity-40"
    >
      <span className="flex min-w-0 flex-col">
        <span className="t-body-lg">{label}</span>
        {hint && <span className="t-body-md text-on-surface-variant">{hint}</span>}
      </span>
      <span
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-full transition-state",
          checked ? "bg-primary" : "bg-surface-highest",
        )}
      >
        <span
          className={cn(
            "absolute top-1 size-5 rounded-full bg-surface-lowest transition-state",
            checked ? "left-6" : "left-1",
          )}
        />
      </span>
    </button>
  );
}

/** Тост на 2,5 с: `[текст, показати]`. */
export function useNotice(): [string | null, (text: string) => void] {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!text) return;
    const timer = setTimeout(() => setText(null), 2500);
    return () => clearTimeout(timer);
  }, [text]);
  return [text, setText];
}
