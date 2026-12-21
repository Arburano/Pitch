import type { AccountWithBalance, Category, TagInfo, Tx } from "@study/finance-module";
import { Button, cn, Icon } from "@study/ui";
import { useEffect, useState } from "react";
import { href } from "../../app/route";
import { useI18n } from "../../i18n";
import { CategoryMark } from "../../shared/CategoryMark";
import { errorMessage, ReadOnlyError, useCommand, useFinance } from "../../shared/data";
import { ErrorLine } from "../../shared/form";
import { dayShort, expenseMoney, money } from "../../shared/format";
import { DetailRow, useTxActions } from "../../shared/ui";

/** Видалення з підтвердженням другим натиском (панель деталей, свайп рядка). */
export function useDeleteTx(onDeleted: () => void) {
  const { t } = useI18n();
  const { mutate } = useFinance();
  const { notice } = useTxActions();
  const [armed, setArmed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remove = async (id: string) => {
    if (armed !== id) return setArmed(id);
    setArmed(null);
    setError(null);
    try {
      await mutate("finance.tx.delete", { id });
      onDeleted();
      notice(t("tx.deleted"));
    } catch (err) {
      console.error("finance: deleting the operation failed", err);
      const text =
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("tx.error", { message: errorMessage(err) });
      setError(text);
      notice(text);
    }
  };
  return { armed, disarm: () => setArmed(null), error, remove };
}

/** Панель деталей на expanded; без вибору — підказка. */
export function TxDetails({
  tx,
  category,
  accounts,
  base,
}: {
  tx: Tx | undefined;
  category: Category | undefined;
  accounts: readonly AccountWithBalance[];
  base: string;
}) {
  const { t } = useI18n();
  return (
    <section aria-label={t("ops.details")} className="rounded-xl bg-surface p-5">
      {tx ? (
        <Details key={tx.id} tx={tx} category={category} accounts={accounts} base={base} />
      ) : (
        <div className="flex flex-col items-center gap-3 py-10 text-center text-on-surface-muted">
          <Icon name="receipt_long" size={24} />
          <p className="t-body-md">{t("ops.details.hint")}</p>
        </div>
      )}
    </section>
  );
}

function Details({
  tx,
  category,
  accounts,
  base,
}: {
  tx: Tx;
  category: Category | undefined;
  accounts: readonly AccountWithBalance[];
  base: string;
}) {
  const { t, locale } = useI18n();
  const { edit } = useTxActions();
  const del = useDeleteTx(() => {});
  const { armed, disarm } = del;
  // Не лишати «Точно видалити» назавжди: випадковий другий клік за хвилину не має видалити.
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(disarm, 4000);
    return () => clearTimeout(timer);
  });
  const account = accounts.find((a) => a.id === tx.accountId);
  const target = accounts.find((a) => a.id === tx.toAccountId);
  const transfer = tx.kind === "transfer";
  const title =
    tx.title || (transfer ? t("overview.add.transfer") : (category?.name ?? t("ops.noCategory")));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        {transfer ? (
          <TransferMark />
        ) : (
          <CategoryMark slot={category?.colorSlot} icon={category?.icon} />
        )}
        <h2 className="t-title-md min-w-0 flex-1 break-words">{title}</h2>
      </div>
      <p className={cn("t-amount", tx.kind === "income" && "text-accent")}>
        {tx.kind === "expense"
          ? expenseMoney(tx.amountMinor, tx.currency)
          : money(tx.amountMinor, tx.currency, transfer ? "auto" : "always")}
      </p>
      <dl className="flex flex-col divide-y divide-outline-variant">
        {tx.currency !== base && (
          <DetailRow label={t("ops.details.base")}>
            <span className="tabular-nums">
              {money(tx.baseAmountMinor, base)}
              {tx.fxRate && (
                <span className="text-on-surface-muted"> · {tx.fxRate.replace(".", ",")}</span>
              )}
            </span>
          </DetailRow>
        )}
        {transfer ? (
          <>
            <DetailRow label={t("transfer.from")}>{account?.name ?? "—"}</DetailRow>
            <DetailRow label={t("transfer.to")}>{target?.name ?? "—"}</DetailRow>
            {tx.toAmountMinor !== null && target && (
              <DetailRow label={t("ops.details.received")}>
                <span className="tabular-nums">{money(tx.toAmountMinor, target.currency)}</span>
              </DetailRow>
            )}
          </>
        ) : (
          <>
            <DetailRow label={t("tx.category")}>{category?.name ?? t("ops.noCategory")}</DetailRow>
            <DetailRow label={t("tx.account")}>{account?.name ?? "—"}</DetailRow>
          </>
        )}
        <DetailRow label={t("tx.date")}>
          {dayShort(tx.localDate, locale)} {tx.localDate.slice(0, 4)}
        </DetailRow>
        {tx.counterparty && (
          <DetailRow label={t("ops.details.counterparty")}>{tx.counterparty}</DetailRow>
        )}
        {tx.tag && (
          <DetailRow label={t("tx.tag")}>
            <a
              href={href({
                tab: "operations",
                kind: tx.kind,
                filter: { all: true, tag: tx.tag },
              })}
              className="text-accent hover:underline"
            >
              {tx.tag}
            </a>
          </DetailRow>
        )}
        {tx.tag && !transfer && <TagTotal tag={tx.tag} kind={tx.kind} base={base} />}
        {tx.note && <DetailRow label={t("tx.note")}>{tx.note}</DetailRow>}
        {tx.subscriptionId && (
          <DetailRow label={t("ops.details.subscription")}>
            <a href={href({ tab: "subs" })} className="text-accent hover:underline">
              {t("nav.subs")}
            </a>
          </DetailRow>
        )}
      </dl>
      <ErrorLine text={del.error} />
      <div className="flex flex-wrap gap-3">
        <Button icon="edit" onClick={() => edit(tx.id)}>
          {t("ops.swipe.edit")}
        </Button>
        <Button icon="delete" onClick={() => void del.remove(tx.id)} className="text-danger">
          {armed ? t("tx.delete.confirm") : t("tx.delete")}
        </Button>
      </div>
    </div>
  );
}

function TagTotal({ tag, kind, base }: { tag: string; kind: Tx["kind"]; base: string }) {
  const { t } = useI18n();
  const tags = useCommand<TagInfo[]>("finance.tag.list", {});
  const info = tags.data?.find((x) => x.tag === tag);
  if (!info) return null;
  return (
    <DetailRow label={t("ops.details.tagTotal", { tag })}>
      <span className="tabular-nums">
        {kind === "income"
          ? money(info.incomeMinor, base, "always")
          : expenseMoney(info.expenseMinor, base)}
      </span>
    </DetailRow>
  );
}

/** Маркер переказу: як у категорій, але без кольорової крапки. */
export function TransferMark() {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-high text-on-surface-variant">
      <Icon name="swap_horiz" size={20} />
    </span>
  );
}
