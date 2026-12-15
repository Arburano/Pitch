import type {
  AccountWithBalance,
  Category,
  FinanceSettings,
  SubPeriod,
  Subscription,
} from "@study/finance-module";
import { Button, cn, Input, SegmentedControl, Sheet, Skeleton } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n";
import { errorMessage, ReadOnlyError, useCommand, useFinance } from "../../shared/data";
import { dayShort, todayLocal } from "../../shared/format";
import { ensureNotifyPermission } from "../../shared/reminders";
import {
  draftFromSub,
  invalidSubFields,
  newSubDraft,
  REMIND_OPTIONS,
  SUB_CURRENCIES,
  type SubDraft,
  subInput,
} from "../../shared/subForm";
import { ErrorCard } from "../../shared/ui";

export type SubSheetTarget = { mode: "new" } | { mode: "edit"; id: string };

/** Редактор підписки: bottom sheet на телефоні, бічна шторка інакше. */
export function SubSheet({
  target,
  onClose,
  onNotice,
}: {
  target: SubSheetTarget | null;
  onClose(): void;
  onNotice(text: string): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title={target?.mode === "edit" ? t("sub.edit") : t("sub.new")}
      closeLabel={t("common.close")}
    >
      {target && (
        <SheetBody
          key={target.mode === "edit" ? target.id : "new"}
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

function SheetBody({ target, onDone }: { target: SubSheetTarget; onDone(text: string): void }) {
  const { t } = useI18n();
  const cats = useCommand<Category[]>("finance.category.list", { kind: "expense" });
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {
    includeArchived: target.mode === "edit",
  });
  const settings = useCommand<FinanceSettings>("finance.settings.get", {});
  // Хуки не можна викликати умовно: для нової підписки замість sub.get — дешевий settings.get.
  const sub = useCommand<Subscription | FinanceSettings>(
    target.mode === "edit" ? "finance.sub.get" : "finance.settings.get",
    target.mode === "edit" ? { id: target.id } : {},
    { once: true },
  );
  const failed = [cats, accounts, settings, sub].find((q) => q.status === "error");
  if (failed?.status === "error") {
    return <ErrorCard title={t("state.error")} message={failed.message} onRetry={failed.retry} />;
  }
  if (!cats.data || !accounts.data || !settings.data || !sub.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-11" />
        <Skeleton className="h-16" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  const prev = target.mode === "edit" ? (sub.data as Subscription) : null;
  const account =
    accounts.data.find((a) => a.id === settings.data?.defaultAccountId) ?? accounts.data[0];
  const initial = prev
    ? draftFromSub(prev)
    : newSubDraft({
        today: todayLocal(),
        accountId: account?.id ?? "",
        currency: account?.currency ?? settings.data.baseCurrency,
        categoryId: cats.data.find((c) => c.name === "Підписки" && !c.archived)?.id ?? null,
        remindDaysBefore: settings.data.remindDaysDefault,
      });
  return (
    <SubForm
      initial={initial}
      prev={prev}
      categories={cats.data}
      accounts={accounts.data}
      onDone={onDone}
    />
  );
}

const PERIODS: SubPeriod[] = ["week", "month", "quarter", "year"];

function SubForm({
  initial,
  prev,
  categories,
  accounts,
  onDone,
}: {
  initial: SubDraft;
  prev: Subscription | null;
  categories: Category[];
  accounts: AccountWithBalance[];
  onDone(text: string): void;
}) {
  const { t, locale } = useI18n();
  const { mutate, notify } = useFinance();
  const ids = useId();
  const [draft, setDraft] = useState<SubDraft>(initial);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (patch: Partial<SubDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const invalid = invalidSubFields(draft);
  const bad = (f: (typeof invalid)[number]) => touched && invalid.includes(f);
  const account = accounts.find((a) => a.id === draft.accountId);
  const currencies = [
    ...new Set([...SUB_CURRENCIES, draft.currency, ...(account ? [account.currency] : [])]),
  ];
  const today = todayLocal();
  const canCharge = prev?.active && prev.nextChargeOn <= today;

  const fail = (what: string, err: unknown) => {
    console.error(`finance: ${what} failed`, err);
    setError(
      err instanceof ReadOnlyError
        ? t("readonly.error")
        : t("tx.error", { message: errorMessage(err) }),
    );
    setBusy(false);
  };

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (invalid.length > 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (prev) await mutate("finance.sub.update", subInput(draft, prev.id));
      else await mutate("finance.sub.add", subInput(draft));
      // Дозвіл на сповіщення — лише за дією користувача (Android 13+).
      if (draft.active) void ensureNotifyPermission(notify);
      onDone(t("sub.saved"));
    } catch (err) {
      fail("saving the subscription", err);
    }
  };

  const charge = async () => {
    if (!prev) return;
    setBusy(true);
    setError(null);
    try {
      await mutate("finance.sub.charge", { id: prev.id });
      onDone(t("sub.charged"));
    } catch (err) {
      fail("recording the charge", err);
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
      await mutate("finance.sub.delete", { id: prev.id });
      onDone(t("sub.deleted"));
    } catch (err) {
      fail("deleting the subscription", err);
    }
  };

  const label = "t-label-sm text-on-surface-muted";
  const select =
    "h-10 touch:h-11 w-full min-w-0 rounded-md border border-outline-variant bg-surface-lowest px-3 t-body-md text-on-surface";
  return (
    <form onSubmit={save} className="flex flex-col gap-5 pb-2">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${ids}-title`} className={label}>
          {t("sub.title")}
        </label>
        <Input
          id={`${ids}-title`}
          value={draft.title}
          maxLength={120}
          autoFocus={!prev}
          placeholder={t("sub.title.placeholder")}
          onChange={(e) => set({ title: e.target.value })}
          aria-invalid={bad("title")}
        />
        {bad("title") && <p className="t-body-md text-danger">{t("sub.title.invalid")}</p>}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${ids}-amount`} className={label}>
            {t("sub.amount")}
          </label>
          <Input
            id={`${ids}-amount`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={draft.amount}
            onChange={(e) => set({ amount: e.target.value })}
            onBlur={() => setTouched(true)}
            aria-invalid={bad("amount")}
            className="tabular-nums"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${ids}-currency`} className={label}>
            {t("sub.currency")}
          </label>
          <select
            id={`${ids}-currency`}
            value={draft.currency}
            onChange={(e) => set({ currency: e.target.value })}
            className={select}
          >
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>
      {bad("amount") && (
        <p role="alert" className="t-body-md -mt-3 text-danger">
          {t("tx.amount.invalid")}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${ids}-account`} className={label}>
            {t("sub.account")}
          </label>
          <select
            id={`${ids}-account`}
            value={draft.accountId}
            onChange={(e) => set({ accountId: e.target.value })}
            className={select}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${ids}-category`} className={label}>
            {t("sub.category")}
          </label>
          <select
            id={`${ids}-category`}
            value={draft.categoryId ?? ""}
            onChange={(e) => set({ categoryId: e.target.value || null })}
            className={select}
          >
            <option value="">{t("sub.noCategory")}</option>
            {categories
              .filter((c) => !c.archived || c.id === draft.categoryId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </div>
      </div>
      {account && account.currency !== draft.currency && (
        <p className="t-body-md -mt-3 text-on-surface-muted">
          {t("sub.foreign", { account: account.currency })}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <span className={label}>{t("sub.period")}</span>
        <SegmentedControl
          block
          label={t("sub.period")}
          value={draft.period}
          onChange={(period) => set({ period })}
          options={PERIODS.map((p) => ({ value: p, label: t(`sub.period.${p}`) }))}
        />
      </div>

      <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${ids}-every`} className={label}>
            {t("sub.every")}
          </label>
          <Input
            id={`${ids}-every`}
            inputMode="numeric"
            value={draft.every}
            onChange={(e) => set({ every: e.target.value })}
            aria-invalid={bad("every")}
            className="tabular-nums"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${ids}-next`} className={label}>
            {t("sub.next")}
          </label>
          <Input
            id={`${ids}-next`}
            type="date"
            value={draft.nextChargeOn}
            required
            onChange={(e) => set({ nextChargeOn: e.target.value })}
            aria-invalid={bad("nextChargeOn")}
          />
        </div>
      </div>
      {bad("every") && <p className="t-body-md -mt-3 text-danger">{t("sub.every.invalid")}</p>}

      <div className="grid grid-cols-2 items-end gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${ids}-remind`} className={label}>
            {t("sub.remind")}
          </label>
          <select
            id={`${ids}-remind`}
            value={draft.remindDaysBefore}
            onChange={(e) => set({ remindDaysBefore: Number(e.target.value) })}
            className={select}
          >
            {[...new Set([...REMIND_OPTIONS, draft.remindDaysBefore])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n < 0
                    ? t("sub.remind.none")
                    : n === 0
                      ? t("sub.remind.same")
                      : t("sub.remind.days", { n })}
                </option>
              ))}
          </select>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={draft.active}
          onClick={() => set({ active: !draft.active })}
          title={t("sub.active.hint")}
          className="flex h-10 touch:h-11 items-center justify-between gap-3 rounded-md border border-outline-variant px-3 t-label-lg"
        >
          {t("sub.active")}
          <span
            className={cn(
              "relative h-5 w-9 shrink-0 rounded-full transition-state",
              draft.active ? "bg-accent" : "bg-surface-highest",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 size-4 rounded-full bg-on-surface transition-state",
                draft.active ? "left-[1.125rem]" : "left-0.5",
              )}
            />
          </span>
        </button>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${ids}-note`} className={label}>
          {t("sub.note")}
        </label>
        <Input
          id={`${ids}-note`}
          value={draft.note}
          maxLength={2000}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>

      {error && (
        <p role="alert" className="t-body-md text-danger">
          {error}
        </p>
      )}

      {canCharge && prev && (
        <Button variant="secondary" icon="receipt_long" onClick={charge} disabled={busy}>
          {t("sub.charge", { date: dayShort(prev.nextChargeOn, locale) })}
        </Button>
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
            {confirmDelete ? t("sub.delete.confirm") : t("sub.delete")}
          </Button>
        )}
        <button
          type="submit"
          disabled={busy}
          className="bg-action inline-flex h-11 flex-1 items-center justify-center rounded-full t-label-lg transition-state hover:brightness-110 disabled:opacity-40"
        >
          {t("tx.save")}
        </button>
      </div>
    </form>
  );
}
