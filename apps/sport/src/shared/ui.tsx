import type { SportSettings, WeightUnit } from "@study/sport-module";
import { Button, cn, Icon, MetaLabel } from "@study/ui";
import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import { useCommand } from "./data";
import { tonnage, weight } from "./format";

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

/** Заголовок секції: «ЦЕЙ ТИЖДЕНЬ» + дія праворуч. */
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
        <MetaLabel>{title}</MetaLabel>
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
        accent ? "bg-accent-soft text-accent" : "bg-surface-high text-on-surface-variant",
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
}: {
  value: string;
  caption: string;
  onDec: () => void;
  onInc: () => void;
  decLabel: string;
  incLabel: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  const btn =
    "flex size-11 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-state hover:bg-surface-highest hover:text-on-surface disabled:opacity-40";
  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 items-center justify-between gap-1 rounded-lg bg-surface-high px-1",
        compact ? "h-14" : "h-(--sp-stepper-h)",
      )}
    >
      <button
        type="button"
        className={btn}
        aria-label={decLabel}
        onClick={onDec}
        disabled={disabled}
      >
        <Icon name="remove" />
      </button>
      <div className="flex min-w-0 flex-col items-center">
        <span className={cn("tabular-nums", compact ? "t-title-lg" : "t-headline-lg")}>
          {value}
        </span>
        <span className="t-label-sm whitespace-nowrap text-on-surface-variant normal-case">
          {caption}
        </span>
      </div>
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
          ? "bg-accent-soft text-accent"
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
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent">
        <Icon name="trophy" filled size={18} />
      </span>
      <p className="t-body-md min-w-0">{children}</p>
    </div>
  );
}

/** Смужка демо-режиму. */
export function DemoBanner() {
  const { t } = useI18n();
  return (
    <p className="t-label-sm border-b border-outline-variant px-4 py-1.5 pt-[calc(var(--s-2)+var(--safe-top))] text-center text-on-surface-muted normal-case">
      {t("mock.banner")}
    </p>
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
