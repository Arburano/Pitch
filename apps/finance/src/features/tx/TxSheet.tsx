import type {
  AccountWithBalance,
  Category,
  ConvertResult,
  FinanceSettings,
  TagInfo,
  Tx,
} from "@study/finance-module";
import { Button, Chip, cn, IconButton, Input, SegmentedControl, Sheet, Skeleton } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { CategoryMark } from "../../shared/CategoryMark";
import { errorMessage, ReadOnlyError, useCommand, useFinance } from "../../shared/data";
import { selectClass } from "../../shared/form";
import { money, todayLocal } from "../../shared/format";
import {
  addInput,
  amountMinor,
  amountText,
  baseByRate,
  draftFromTx,
  invalidTxFields,
  newTxDraft,
  type TxDraft,
  type TxFormKind,
  updateInput,
} from "../../shared/txForm";
import { ErrorCard } from "../../shared/ui";

export type TxSheetTarget = { mode: "new"; kind: TxFormKind } | { mode: "edit"; id: string };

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
  const tags = useCommand<TagInfo[]>("finance.tag.list", {});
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
    ? draftFromTx(prev, accounts.data.find((a) => a.id === prev.toAccountId)?.currency)
    : newTxDraft(
        target.mode === "new" ? target.kind : "expense",
        settings.data.defaultAccountId ?? accounts.data[0]?.id ?? "",
        today,
      );
  return (
    <TxForm
      initial={initial}
      prev={prev}
      today={today}
      categories={cats.data}
      accounts={accounts.data}
      base={settings.data.baseCurrency}
      // Підказки тегів необов'язкові: не прочитались — форма працює без них.
      tags={tags.data ?? []}
      onDone={onDone}
    />
  );
}

/** Сума за курсом дня: еквівалент у базовій валюті або підказка для «Отримано». */
function DayRate({
  minor,
  from,
  to,
  date,
  onUse,
}: {
  minor: number;
  from: string;
  to: string;
  date: string;
  onUse?(minor: number): void;
}) {
  const { t } = useI18n();
  const q = useCommand<ConvertResult>("finance.market.convert", {
    amountMinor: minor,
    from,
    to,
    date,
  });
  const value = q.data?.minor ?? null;
  if (q.status === "loading") return <span className="t-body-md text-on-surface-muted">…</span>;
  if (value === null)
    return <span className="t-body-md text-on-surface-muted">{t("tx.rate.unknown")}</span>;
  const text = t("tx.rate.day", { amount: money(value, to) });
  if (!onUse || value <= 0)
    return <span className="t-body-md tabular-nums text-on-surface-muted">{text}</span>;
  return (
    <button
      type="button"
      onClick={() => onUse(value)}
      className="t-body-md min-h-6 touch:min-h-11 self-start text-left tabular-nums text-accent hover:underline"
    >
      {text}
    </button>
  );
}

function TxForm({
  initial,
  prev,
  today,
  categories,
  accounts,
  base,
  tags,
  onDone,
}: {
  initial: TxDraft;
  prev: Tx | null;
  today: string;
  categories: Category[];
  accounts: AccountWithBalance[];
  base: string;
  tags: TagInfo[];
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
  const transfer = draft.kind === "transfer";
  // Другий рахунок типово — перший інший; вибір користувача — draft.toAccountId.
  const toAccountId =
    draft.toAccountId || accounts.find((a) => a.id !== draft.accountId && !a.archived)?.id || "";
  const target = accounts.find((a) => a.id === toAccountId);
  const cross = transfer && target !== undefined && target.currency !== currency;
  const full: TxDraft = transfer ? { ...draft, toAccountId } : draft;
  const invalid = invalidTxFields(full, { from: currency, to: target?.currency ?? null });
  const bad = (f: (typeof invalid)[number]) => touched && invalid.includes(f);
  const foreign = currency !== base;
  // Без нового курсу зміна операції лишає збережений знімок, а не бере курс дня.
  const savedRate = prev?.currency === currency ? (prev.fxRate ?? "") : "";
  const typedBase = baseByRate(minor, currency, base, draft.fxRate || savedRate);
  const kindCats = categories.filter(
    (c) => c.kind === draft.kind && (!c.archived || c.id === draft.categoryId),
  );

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (invalid.length > 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (prev) await mutate("finance.tx.update", updateInput(prev.id, full, prev));
      else await mutate("finance.tx.add", addInput(full, today));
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
  const accountOptions = accounts.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name} · {a.currency}
    </option>
  ));
  const typedTag = draft.tag.trim().toLocaleLowerCase();
  const tagHints = tags
    .map((x) => x.tag)
    .filter((x) => x !== draft.tag.trim() && x.toLocaleLowerCase().includes(typedTag))
    .slice(0, 5);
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
          { value: "transfer", label: t("tx.transfer") },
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
        {foreign &&
          minor !== null &&
          (typedBase !== null ? (
            <span className="t-body-md tabular-nums text-on-surface-muted">
              {t(draft.fxRate ? "tx.rate.typed" : "tx.rate.saved", {
                amount: money(typedBase, base),
              })}
            </span>
          ) : (
            <DayRate minor={minor} from={currency} to={base} date={draft.date} />
          ))}
      </div>

      {transfer && accounts.length < 2 && (
        <p className="t-body-md text-on-surface-muted">{t("transfer.noAccounts")}</p>
      )}
      {transfer && accounts.length >= 2 && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${ids}-from`} className={label}>
                {t("transfer.from")}
              </label>
              <select
                id={`${ids}-from`}
                value={draft.accountId}
                onChange={(e) => set({ accountId: e.target.value, toAmount: "", fxRate: "" })}
                className={selectClass}
              >
                {accountOptions}
              </select>
            </div>
            <IconButton
              icon="swap_vert"
              label={t("transfer.swap")}
              className="row-span-2"
              onClick={() =>
                set({
                  accountId: toAccountId,
                  toAccountId: draft.accountId,
                  toAmount: "",
                  fxRate: "",
                })
              }
            />
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${ids}-to`} className={label}>
                {t("transfer.to")}
              </label>
              <select
                id={`${ids}-to`}
                value={toAccountId}
                onChange={(e) => set({ toAccountId: e.target.value, toAmount: "" })}
                aria-invalid={bad("toAccount")}
                className={selectClass}
              >
                {accountOptions}
              </select>
            </div>
          </div>
          {toAccountId === draft.accountId && (
            <p className="t-body-md text-danger">{t("transfer.same")}</p>
          )}
          {(cross || initial.toAmount !== "") && target && (
            <div className="flex flex-col gap-1">
              <label htmlFor={`${ids}-toAmount`} className={label}>
                {t("transfer.toAmount", { currency: target.currency })}
              </label>
              <Input
                id={`${ids}-toAmount`}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={draft.toAmount}
                onChange={(e) => set({ toAmount: e.target.value })}
                aria-invalid={bad("toAmount")}
                className="tabular-nums"
              />
              {bad("toAmount") && <p className="t-body-md text-danger">{t("tx.amount.invalid")}</p>}
              {cross && minor !== null && (
                <DayRate
                  minor={minor}
                  from={currency}
                  to={target.currency}
                  date={draft.date}
                  onUse={(v) => set({ toAmount: amountText(v, target.currency) })}
                />
              )}
            </div>
          )}
        </div>
      )}

      {!transfer && (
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
      )}

      <div className={cn("grid gap-3", transfer && !foreign ? "grid-cols-1" : "grid-cols-2")}>
        {!transfer && (
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`${ids}-account`} className={label}>
              {t("tx.account")}
            </label>
            <select
              id={`${ids}-account`}
              value={draft.accountId}
              onChange={(e) => set({ accountId: e.target.value, fxRate: "" })}
              className={selectClass}
            >
              {accountOptions}
            </select>
          </div>
        )}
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
        {foreign && (
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`${ids}-rate`} className={label}>
              {t("tx.rate", { base, currency })}
            </label>
            <Input
              id={`${ids}-rate`}
              inputMode="decimal"
              autoComplete="off"
              value={draft.fxRate}
              placeholder={
                prev?.fxRate && prev.currency === currency
                  ? prev.fxRate.replace(".", ",")
                  : t("tx.rate.placeholder")
              }
              onChange={(e) => set({ fxRate: e.target.value })}
              aria-invalid={bad("fxRate")}
              className="tabular-nums"
            />
            {bad("fxRate") && <p className="t-body-md text-danger">{t("tx.rate.invalid")}</p>}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-tag`} className={label}>
          {t("tx.tag")}
        </label>
        <Input
          id={`${ids}-tag`}
          value={draft.tag}
          maxLength={60}
          autoComplete="off"
          placeholder={t("tx.tag.placeholder")}
          onChange={(e) => set({ tag: e.target.value })}
        />
        {tagHints.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {tagHints.map((x) => (
              <Chip key={x} label={x} onClick={() => set({ tag: x })} />
            ))}
          </div>
        )}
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
          disabled={minor === null || busy || (transfer && accounts.length < 2)}
          className="bg-action inline-flex h-11 flex-1 items-center justify-center rounded-full t-label-lg transition-state hover:brightness-110 disabled:opacity-40"
        >
          {t("tx.save")}
        </button>
      </div>
    </form>
  );
}
