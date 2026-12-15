import type { BudgetListResult, Category, FinanceSettings } from "@study/finance-module";
import { Input, Sheet, Skeleton } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n";
import {
  type BudgetDraft,
  budgetOps,
  draftFromBudgets,
  invalidFields,
  TOTAL_FIELD,
} from "../../shared/budgetForm";
import { CategoryMark } from "../../shared/CategoryMark";
import { errorMessage, ReadOnlyError, useCommand, useFinance } from "../../shared/data";
import { monthTitle } from "../../shared/format";
import { ErrorCard } from "../../shared/ui";

/** «Налаштувати бюджет»: ліміт місяця й ліміти категорій верхнього рівня. */
export function BudgetSheet({
  open,
  month,
  onClose,
}: {
  open: boolean;
  month: string;
  onClose(): void;
}) {
  const { t, locale } = useI18n();
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("budget.sheet.title", { month: monthTitle(month, locale) })}
      closeLabel={t("common.close")}
    >
      {open && <SheetBody key={month} month={month} onDone={onClose} />}
    </Sheet>
  );
}

function SheetBody({ month, onDone }: { month: string; onDone(): void }) {
  const { t } = useI18n();
  const list = useCommand<BudgetListResult>("finance.budget.list", { month }, { once: true });
  const cats = useCommand<Category[]>("finance.category.list", { kind: "expense" });
  const settings = useCommand<FinanceSettings>("finance.settings.get", {});
  const failed = [list, cats, settings].find((q) => q.status === "error");
  if (failed?.status === "error") {
    return <ErrorCard title={t("state.error")} message={failed.message} onRetry={failed.retry} />;
  }
  if (!list.data || !cats.data || !settings.data) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </div>
    );
  }
  return (
    <BudgetForm
      month={month}
      list={list.data}
      categories={cats.data.filter((c) => !c.parentId)}
      currency={settings.data.baseCurrency}
      onDone={onDone}
    />
  );
}

function BudgetForm({
  month,
  list,
  categories,
  currency,
  onDone,
}: {
  month: string;
  list: BudgetListResult;
  categories: Category[];
  currency: string;
  onDone(): void;
}) {
  const { t, locale } = useI18n();
  const { mutate } = useFinance();
  const ids = useId();
  const [draft, setDraft] = useState<BudgetDraft>(() => draftFromBudgets(list.items, currency));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalid = invalidFields(draft, currency);
  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid.length > 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      for (const op of budgetOps(list.items, draft, currency)) {
        if (op.op === "set") {
          await mutate("finance.budget.set", {
            month,
            categoryId: op.categoryId,
            limitMinor: op.limitMinor,
          });
        } else {
          await mutate("finance.budget.delete", { month, categoryId: op.categoryId });
        }
      }
      onDone();
    } catch (err) {
      console.error("finance: saving the budget failed", err);
      setError(
        err instanceof ReadOnlyError
          ? t("readonly.error")
          : t("tx.error", { message: errorMessage(err) }),
      );
      setBusy(false);
    }
  };

  const field = (key: string, label: string, mark?: Category) => (
    <div key={key} className="flex items-center gap-3">
      {mark ? (
        <CategoryMark slot={mark.colorSlot} icon={mark.icon} />
      ) : (
        <span className="size-10 shrink-0" />
      )}
      <label htmlFor={`${ids}-${key}`} className="t-label-lg min-w-0 flex-1 truncate">
        {label}
      </label>
      <Input
        id={`${ids}-${key}`}
        inputMode="decimal"
        autoComplete="off"
        placeholder={t("budget.sheet.none")}
        value={draft[key] ?? ""}
        onChange={(e) => set(key, e.target.value)}
        aria-invalid={invalid.includes(key)}
        className="w-36 shrink-0"
      />
    </div>
  );

  return (
    <form onSubmit={save} className="flex flex-col gap-4 pb-2">
      <p className="t-body-md text-on-surface-muted">
        {list.inheritedFrom
          ? t("budget.sheet.inherited", { month: monthTitle(list.inheritedFrom, locale) })
          : t("budget.sheet.hint", { currency })}
      </p>
      {field(TOTAL_FIELD, t("budget.sheet.total"))}
      <h3 className="t-label-sm text-on-surface-muted">{t("budget.categories")}</h3>
      <div className="flex flex-col gap-2">{categories.map((c) => field(c.id, c.name, c))}</div>
      {invalid.length > 0 && (
        <p role="alert" className="t-body-md text-danger">
          {t("tx.amount.invalid")}
        </p>
      )}
      {error && (
        <p role="alert" className="t-body-md text-danger">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={invalid.length > 0 || busy}
        className="bg-action inline-flex h-11 items-center justify-center rounded-full t-label-lg transition-state hover:brightness-110 disabled:opacity-40"
      >
        {t("tx.save")}
      </button>
    </form>
  );
}
