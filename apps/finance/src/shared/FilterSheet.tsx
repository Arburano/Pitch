import type { AccountWithBalance, Category, TagInfo } from "@study/finance-module";
import { Button, Input, SegmentedControl, Sheet } from "@study/ui";
import { type FormEvent, useId, useState } from "react";
import type { OpsFilter } from "../app/route";
import { useI18n } from "../i18n";
import { useCommand } from "./data";
import { Field, selectClass, submitClass } from "./form";
import { todayLocal } from "./format";
import {
  cleanFilter,
  monthBounds,
  NO_CATEGORY,
  ownKey,
  type Period,
  periodOf,
  withPeriod,
} from "./ops";

/** Які умови показувати: Аналітика має лише період і рахунок. */
export interface FilterFields {
  /** Категорії цього типу; undefined — без вибору категорії. */
  categoryKind?: "expense" | "income";
  tag?: boolean;
  all?: boolean;
}

/** Шторка фільтрів (Операції, Аналітика): період, рахунок, категорія, тег. */
export function FilterSheet({
  open,
  onClose,
  value,
  fields,
  onApply,
}: {
  open: boolean;
  onClose(): void;
  value: OpsFilter | undefined;
  fields: FilterFields;
  onApply(f: OpsFilter): void;
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("filter.open")}
      closeLabel={t("common.close")}
    >
      {open && (
        <FilterForm
          value={value ?? {}}
          fields={fields}
          onApply={(f) => {
            onApply(f);
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}

function FilterForm({
  value,
  fields,
  onApply,
}: {
  value: OpsFilter;
  fields: FilterFields;
  onApply(f: OpsFilter): void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const today = todayLocal();
  const thisMonth = today.slice(0, 7);
  const [draft, setDraft] = useState<OpsFilter>(value);
  const start = periodOf(value, thisMonth);
  const [type, setType] = useState<Period["type"]>(start.type);
  const [range, setRange] = useState(
    start.type === "range"
      ? { from: start.from, to: start.to }
      : monthBounds(start.type === "month" ? start.month : thisMonth),
  );
  const month = start.type === "month" ? start.month : thisMonth;
  // Списки для вибору: поки читаються (чи не прочитались) — лишається «Усі» й поточне значення.
  const accounts = useCommand<AccountWithBalance[]>("finance.account.list", {
    includeArchived: true,
  });
  const cats = useCommand<Category[]>("finance.category.list", {});
  const tags = useCommand<TagInfo[]>("finance.tag.list", {});
  const badRange = type === "range" && !(range.from && range.to && range.from <= range.to);
  const apply = (e: FormEvent) => {
    e.preventDefault();
    if (badRange) return;
    const p: Period =
      type === "all" ? { type } : type === "range" ? { type, ...range } : { type, month };
    onApply(withPeriod(cleanFilter(draft), p, thisMonth));
  };
  const list = (cats.data ?? []).filter((c) => c.kind === fields.categoryKind);
  const known = new Set(list.map((c) => c.id));
  const tops = list.filter((c) => !c.parentId || !known.has(c.parentId));
  const options = tops.flatMap((c) => {
    const subs = list.filter((x) => x.parentId === c.id);
    return [
      { key: c.id, name: c.name },
      ...subs.map((x) => ({ key: x.id, name: `– ${x.name}` })),
      ...(subs.length > 0
        ? [{ key: ownKey(c.id), name: `– ${t("ops.own", { name: c.name })}` }]
        : []),
    ];
  });
  const tagNames = (tags.data ?? []).map((x) => x.tag);
  if (draft.tag && !tagNames.includes(draft.tag)) tagNames.unshift(draft.tag);
  return (
    <form onSubmit={apply} className="flex flex-col gap-5 pb-2">
      <div className="flex flex-col gap-3">
        <SegmentedControl
          block
          label={t("filter.period")}
          value={type}
          onChange={setType}
          options={[
            { value: "month", label: t("filter.period.month") },
            { value: "range", label: t("filter.period.range") },
            ...(fields.all ? [{ value: "all" as const, label: t("filter.period.all") }] : []),
          ]}
        />
        {type === "range" && (
          <div className="grid grid-cols-2 gap-3">
            <Field id={`${ids}-from`} text={t("filter.from")}>
              <Input
                id={`${ids}-from`}
                type="date"
                value={range.from}
                max={today}
                onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
                aria-invalid={badRange}
              />
            </Field>
            <Field id={`${ids}-to`} text={t("filter.to")}>
              <Input
                id={`${ids}-to`}
                type="date"
                value={range.to}
                onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
                aria-invalid={badRange}
              />
            </Field>
          </div>
        )}
        {badRange && <p className="t-body-md text-danger">{t("filter.range.invalid")}</p>}
      </div>
      <Field id={`${ids}-account`} text={t("tx.account")}>
        <select
          id={`${ids}-account`}
          value={draft.account ?? ""}
          onChange={(e) => setDraft((d) => ({ ...d, account: e.target.value }))}
          className={selectClass}
        >
          <option value="">{t("filter.any")}</option>
          {(accounts.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.currency}
            </option>
          ))}
        </select>
      </Field>
      {fields.categoryKind && (
        <Field id={`${ids}-category`} text={t("tx.category")}>
          <select
            id={`${ids}-category`}
            value={draft.category ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))}
            className={selectClass}
          >
            <option value="">{t("filter.any")}</option>
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.name}
              </option>
            ))}
            <option value={NO_CATEGORY}>{t("ops.noCategory")}</option>
          </select>
        </Field>
      )}
      {fields.tag && (
        <Field id={`${ids}-tag`} text={t("tx.tag")}>
          <select
            id={`${ids}-tag`}
            value={draft.tag ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, tag: e.target.value }))}
            className={selectClass}
          >
            <option value="">{t("filter.any")}</option>
            {tagNames.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="flex gap-3">
        <Button className="h-11" onClick={() => onApply({})}>
          {t("filter.reset")}
        </Button>
        <button type="submit" disabled={badRange} className={submitClass}>
          {t("filter.apply")}
        </button>
      </div>
    </form>
  );
}
