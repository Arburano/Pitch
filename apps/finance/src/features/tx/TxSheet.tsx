import type { AccountWithBalance, Category, FinanceSettings, Tx } from "@study/finance-module";
import { Button, cn, Input, SegmentedControl, Sheet, Skeleton } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { CategoryMark } from "../../shared/CategoryMark";
import { errorMessage, ReadOnlyError, useCommand, useFinance } from "../../shared/data";
import { todayLocal } from "../../shared/format";
import { addInput, amountMinor, draftFromTx, type TxDraft, updateInput } from "../../shared/txForm";
import { ErrorCard } from "../../shared/ui";

export type TxSheetTarget =
  | { mode: "new"; kind: "expense" | "income" }
  | { mode: "edit"; id: string };

/**
 * «Додати операцію» / зміна наявної: bottom sheet на телефоні, бічна шторка інакше.
 * Enter у полі — зберегти; Esc — закрити (vaul).
 */
export function TxSheet({
  target,
  onClose,
  onNotice,
}: {
  target: TxSheetTarget | null;
  onClose(): void;
  onNotice(text: string): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title={target?.mode === "edit" ? t("tx.edit") : t("tx.new")}
      closeLabel={t("common.close")}
    >
      {target && (
        <TxSheetBody
          key={target.mode === "edit" ? target.id : `new-${target.kind}`}
          target={target}
          onDone={(text) => {
            onNotice(text);
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}

function TxSheetBody({ target, onDone }: { target: TxSheetTarget; onDone(text: string): void }) {
  const { t } = useI18n();
  const cats = useCommand<Category[]>("finance.category.list", {});
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {
    includeArchived: target.mode === "edit",
  });
  const settings = useCommand<FinanceSettings>("finance.settings.get", {});
  // Хуки не можна викликати умовно: для нової операції замість tx.get — дешевий settings.get.
  const tx = useCommand<Tx | FinanceSettings>(
    target.mode === "edit" ? "finance.tx.get" : "finance.settings.get",
    target.mode === "edit" ? { id: target.id } : {},
    { once: true },
  );
  const failed = [cats, accounts, settings, tx].find((q) => q.status === "error");
  if (failed?.status === "error") {
    return <ErrorCard title={t("state.error")} message={failed.message} onRetry={failed.retry} />;
  }
  if (!cats.data || !accounts.data || !settings.data || !tx.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-10" />
        <Skeleton className="h-16" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  const today = todayLocal();
  const prev = target.mode === "edit" ? (tx.data as Tx) : null;
  const initial: TxDraft = prev
    ? draftFromTx(prev)
    : {
        kind: target.mode === "new" ? target.kind : "expense",
        amount: "",
        accountId: settings.data.defaultAccountId ?? accounts.data[0]?.id ?? "",
        categoryId: null,
        date: today,
        note: "",
      };
  return (
    <TxForm
      initial={initial}
      prev={prev}
      today={today}
      categories={cats.data}
      accounts={accounts.data}
      onDone={onDone}
    />
  );
}

function TxForm({
  initial,
  prev,
  today,
  categories,
  accounts,
  onDone,
}: {
  initial: TxDraft;
  prev: Tx | null;
  today: string;
  categories: Category[];
  accounts: AccountWithBalance[];
  onDone(text: string): void;
}) {
  const { t } = useI18n();
  const { mutate } = useFinance();
  const ids = useId();
  const [draft, setDraft] = useState<TxDraft>(initial);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (patch: Partial<TxDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const account = accounts.find((a) => a.id === draft.accountId);
  const currency = account?.currency ?? "UAH";
  const minor = amountMinor(draft.amount, currency);
  const kindCats = categories.filter(
    (c) => c.kind === draft.kind && (!c.archived || c.id === draft.categoryId),
  );

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (minor === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (prev) await mutate("finance.tx.update", updateInput(prev.id, draft, prev));
      else await mutate("finance.tx.add", addInput(draft, today));
      onDone(t("tx.saved"));
    } catch (err) {
      console.error("finance: saving the operation failed", err);
      setError(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("tx.error", { message: errorMessage(err) }),
      );
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!prev) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await mutate("finance.tx.delete", { id: prev.id });
      onDone(t("tx.deleted"));
    } catch (err) {
      console.error("finance: deleting the operation failed", err);
      setError(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("tx.error", { message: errorMessage(err) }),
      );
      setBusy(false);
    }
  };

  const label = "t-label-sm text-on-surface-muted";
  return (
    <form onSubmit={save} className="flex flex-col gap-5 pb-2">
      <SegmentedControl
        block
        label={t("tx.kind")}
        value={draft.kind}
        onChange={(kind) =>
          set({ kind, categoryId: kind === draft.kind ? draft.categoryId : null })
        }
        options={[
          { value: "expense", label: t("tx.expense") },
          { value: "income", label: t("tx.income") },
        ]}
      />

      <div className="flex flex-col gap-1">
        <label htmlFor={`${ids}-amount`} className={label}>
          {t("tx.amount")}
        </label>
        <div className="flex items-baseline gap-2 border-b border-outline-variant pb-1 focus-within:border-accent">
          <input
            id={`${ids}-amount`}
            inputMode="decimal"
            autoComplete="off"
            // biome-ignore lint/a11y/noAutofocus: сума — перше, що вводять (< 10 с на операцію)
            autoFocus={!prev}
            placeholder="0"
            value={draft.amount}
            onChange={(e) => set({ amount: e.target.value })}
            onBlur={() => setTouched(true)}
            aria-invalid={touched && minor === null}
            aria-describedby={`${ids}-amount-hint`}
            className={cn(
              "t-amount w-full min-w-0 bg-transparent outline-none placeholder:text-on-surface-muted",
              draft.kind === "income" ? "text-accent" : "text-on-surface",
            )}
          />
          <span className="t-title-lg text-on-surface-variant">{currency}</span>
        </div>
        <p
          id={`${ids}-amount-hint`}
          className={cn("t-body-md text-danger", !(touched && minor === null) && "sr-only")}
        >
          {t("tx.amount.invalid")}
        </p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className={cn(label, "mb-2")}>{t("tx.category")}</legend>
        <div className="grid grid-cols-4 gap-2">
          {kindCats.map((c) => {
            const on = c.id === draft.categoryId;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => set({ categoryId: on ? null : c.id })}
                className={cn(
                  "flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-2 transition-state",
                  on ? "bg-accent-container ring-2 ring-accent" : "hover:bg-surface-high",
                )}
              >
                <CategoryMark slot={c.colorSlot} icon={c.icon} />
                <span className="t-body-md w-full truncate text-center">{c.name}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${ids}-account`} className={label}>
            {t("tx.account")}
          </label>
          <select
            id={`${ids}-account`}
            value={draft.accountId}
            onChange={(e) => set({ accountId: e.target.value })}
            className="h-10 touch:h-11 rounded-md border border-outline-variant bg-surface-lowest px-3 t-body-md text-on-surface"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${ids}-date`} className={label}>
            {t("tx.date")}
          </label>
          <Input
            id={`${ids}-date`}
            type="date"
            value={draft.date}
            max={today}
            required
            onChange={(e) => set({ date: e.target.value || today })}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${ids}-note`} className={label}>
          {t("tx.note")}
        </label>
        <Input
          id={`${ids}-note`}
          value={draft.note}
          maxLength={2000}
          placeholder={t("tx.note.placeholder")}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>

      {error && (
        <p role="alert" className="t-body-md text-danger">
          {error}
        </p>
      )}

      <div className="flex gap-3">
        {prev && (
          <Button
            variant="secondary"
            icon="delete"
            onClick={remove}
            disabled={busy}
            className="text-danger"
          >
            {confirmDelete ? t("tx.delete.confirm") : t("tx.delete")}
          </Button>
        )}
        <button
          type="submit"
          disabled={minor === null || busy}
          className="bg-action inline-flex h-11 flex-1 items-center justify-center rounded-full t-label-lg transition-state hover:brightness-110 disabled:opacity-40"
        >
          {t("tx.save")}
        </button>
      </div>
    </form>
  );
}
