import { Button, cn, Icon, IconButton } from "@study/ui";
import { createContext, type ReactNode, useContext } from "react";
import { useI18n } from "../i18n";
import { monthTitle } from "./format";

/** Картка помилки: причина й «Повторити»; решта екрана лишається доступною. */
export function ErrorCard({
  title,
  message,
  onRetry,
}: {
  title: string;
  message?: string;
  onRetry(): void;
}) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg bg-surface p-4">
      <p className="t-title-md">{title}</p>
      {message && <p className="t-body-md break-words text-on-surface-variant">{message}</p>}
      <Button variant="secondary" icon="refresh" onClick={onRetry}>
        {t("common.retry")}
      </Button>
    </div>
  );
}

/** ‹ грудень 2026 › — перемикач місяців. */
export function MonthSwitcher({
  month,
  onChange,
  max,
  className,
}: {
  month: string;
  onChange(month: string): void;
  /** Останній дозволений місяць (поточний). */
  max: string;
  className?: string;
}) {
  const { t, locale } = useI18n();
  const shift = (d: number) => {
    const [y, m] = month.split("-").map(Number) as [number, number];
    const total = y * 12 + (m - 1) + d;
    onChange(`${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`);
  };
  return (
    <div className={cn("flex items-center gap-1", className)}>
      <IconButton icon="chevron_left" label={t("ops.month.prev")} onClick={() => shift(-1)} />
      <span className="min-w-36 text-center t-label-lg first-letter:uppercase" aria-live="polite">
        {monthTitle(month, locale)}
      </span>
      <IconButton
        icon="chevron_right"
        label={t("ops.month.next")}
        onClick={() => shift(1)}
        disabled={month >= max}
      />
    </div>
  );
}

/** Короткий статус знизу. */
export function NoticeBar({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <output className="t-label-lg fixed inset-x-4 bottom-[calc(var(--shell-bottomnav-h)+var(--s-6)+var(--safe-bottom))] z-30 mx-auto block max-w-sm rounded-lg bg-surface-highest px-4 py-3 text-center text-on-surface">
      {text}
    </output>
  );
}

export type TxDraftKind = "expense" | "income" | "transfer";

export interface TxActions {
  /** Нова операція (тип — вкладка, з якої відкрили). */
  add(kind: TxDraftKind): void;
  /** Короткий статус знизу (після дії зі списку чи панелі деталей). */
  notice(text: string): void;
  /** Змінити наявну. */
  edit(id: string): void;
}

export const TxActionsContext = createContext<TxActions>({
  add: () => {},
  edit: () => {},
  notice: () => {},
});
export const useTxActions = () => useContext(TxActionsContext);

/** Плаваюча кнопка «+»: над нижньою панеллю на телефоні, у куті — інакше. */
export function Fab({
  label,
  onClick,
  raised,
}: {
  label: string;
  onClick(): void;
  raised: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "bg-action fixed right-5 z-30 flex size-14 items-center justify-center rounded-full transition-state hover:brightness-110",
        raised
          ? "bottom-[calc(var(--shell-bottomnav-h)+var(--s-4)+var(--safe-bottom))]"
          : "bottom-[calc(var(--s-6)+var(--safe-bottom))]",
      )}
    >
      <Icon name="add" size={24} />
    </button>
  );
}

export function Section({
  title,
  action,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <h2 className="t-label-sm text-on-surface-muted">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Активна умова фільтра з «×»: тап прибирає її. */
export function FilterTag({ label, onRemove }: { label: string; onRemove(): void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={t("filter.remove", { label })}
      className="inline-flex h-8 touch:h-10 max-w-full min-w-0 items-center gap-1.5 rounded-full bg-accent-container px-3 t-label-lg text-accent transition-state hover:brightness-110"
    >
      <span className="truncate">{label}</span>
      <Icon name="close" size={16} />
    </button>
  );
}

/** Рядок «назва — значення» в панелях деталей. */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="t-body-md shrink-0 text-on-surface-muted">{label}</dt>
      <dd className="t-body-md min-w-0 break-words text-right text-on-surface">{children}</dd>
    </div>
  );
}
