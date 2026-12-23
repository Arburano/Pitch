import type { SubMonth, SubRow, TxListResult } from "@study/finance-module";
import { Button, Icon, Skeleton } from "@study/ui";
import { useState } from "react";
import { useI18n } from "../../i18n";
import { CategoryMark } from "../../shared/CategoryMark";
import { errorMessage, ReadOnlyError, useCommand, useFinance } from "../../shared/data";
import { ErrorLine } from "../../shared/form";
import { dayShort, expenseMoney, money } from "../../shared/format";
import { DetailRow, ErrorCard } from "../../shared/ui";
import { periodLabel } from "./period";

/** Панель деталей підписки на expanded: параметри, пауза, історія списань. */
export function SubDetails({
  row,
  data,
  onEdit,
  onNotice,
}: {
  row: SubRow | undefined;
  data: SubMonth;
  onEdit(id: string): void;
  onNotice(text: string): void;
}) {
  const { t } = useI18n();
  return (
    <section aria-label={t("subs.details")} className="rounded-xl bg-surface p-5">
      {row ? (
        <Details key={row.id} row={row} data={data} onEdit={onEdit} onNotice={onNotice} />
      ) : (
        <div className="flex flex-col items-center gap-3 py-10 text-center text-on-surface-muted">
          <Icon name="autorenew" size={24} />
          <p className="t-body-md">{t("subs.details.hint")}</p>
        </div>
      )}
    </section>
  );
}

function Details({
  row,
  data,
  onEdit,
  onNotice,
}: {
  row: SubRow;
  data: SubMonth;
  onEdit(id: string): void;
  onNotice(text: string): void;
}) {
  const { t, locale } = useI18n();
  const { mutate } = useFinance();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = data.baseCurrency;
  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      await mutate(row.active ? "finance.sub.pause" : "finance.sub.resume", { id: row.id });
      onNotice(t(row.active ? "subs.paused" : "subs.resumed"));
    } catch (err) {
      console.error("finance: changing the subscription state failed", err);
      setError(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("tx.error", { message: errorMessage(err) }),
      );
    } finally {
      setBusy(false);
    }
  };
  const remind = row.remindDaysBefore;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <CategoryMark slot={row.category?.colorSlot} icon={row.category?.icon ?? "repeat"} />
        <h2 className="t-title-md min-w-0 flex-1 break-words">{row.title}</h2>
      </div>
      <div className="flex flex-col gap-0.5">
        <p className="t-amount">{money(row.amountMinor, row.currency)}</p>
        <p className="t-body-md text-on-surface-muted">{periodLabel(t, row.period, row.every)}</p>
      </div>
      <dl className="flex flex-col divide-y divide-outline-variant">
        <DetailRow label={t("sub.next")}>
          {row.active ? (
            <span className={row.badge === "overdue" ? "text-danger" : undefined}>
              {dayShort(row.nextChargeOn, locale)} {row.nextChargeOn.slice(0, 4)}
            </span>
          ) : (
            t("subs.badge.paused")
          )}
        </DetailRow>
        {row.monthlyBaseMinor !== null && (
          <DetailRow label={t("subs.details.monthly")}>
            <span className="tabular-nums">≈ {money(row.monthlyBaseMinor, base)}</span>
          </DetailRow>
        )}
        <DetailRow label={t("sub.account")}>{row.accountName ?? "—"}</DetailRow>
        <DetailRow label={t("sub.category")}>{row.category?.name ?? t("sub.noCategory")}</DetailRow>
        <DetailRow label={t("sub.remind")}>
          {remind < 0
            ? t("sub.remind.none")
            : remind === 0
              ? t("sub.remind.same")
              : t("sub.remind.days", { n: remind })}
        </DetailRow>
        {row.note && <DetailRow label={t("sub.note")}>{row.note}</DetailRow>}
      </dl>
      <ErrorLine text={error} />
      <div className="flex flex-wrap gap-3">
        <Button icon="edit" onClick={() => onEdit(row.id)}>
          {t("subs.details.edit")}
        </Button>
        <Button
          icon={row.active ? "pause" : "play_arrow"}
          onClick={() => void toggle()}
          disabled={busy}
        >
          {t(row.active ? "subs.details.pause" : "subs.details.resume")}
        </Button>
      </div>
      <History id={row.id} />
    </div>
  );
}

function History({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const q = useCommand<TxListResult>("finance.tx.list", { subscriptionId: id, limit: 6 });
  if (q.status === "error") {
    return <ErrorCard title={t("state.error")} message={q.message} onRetry={q.retry} />;
  }
  const items = q.data?.days.flatMap((d) => d.items);
  return (
    <section className="flex flex-col gap-1">
      <h3 className="t-label-sm text-on-surface-muted">{t("subs.details.history")}</h3>
      {!items ? (
        <Skeleton className="h-16" />
      ) : items.length === 0 ? (
        <p className="t-body-md text-on-surface-muted">{t("subs.details.history.empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-outline-variant">
          {items.map((tx) => (
            <li key={tx.id} className="flex justify-between py-1.5 t-body-md tabular-nums">
              <span className="text-on-surface-variant">
                {dayShort(tx.localDate, locale)} {tx.localDate.slice(0, 4)}
              </span>
              <span>{expenseMoney(tx.amountMinor, tx.currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
