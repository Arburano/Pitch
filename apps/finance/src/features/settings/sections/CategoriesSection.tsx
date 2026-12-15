import type { Category } from "@study/finance-module";
import { Button, cn, Icon, Input, SegmentedControl, Sheet, Skeleton } from "@study/ui";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { href } from "../../../app/route";
import { useI18n } from "../../../i18n";
import { CategoryMark } from "../../../shared/CategoryMark";
import { CATEGORY_ICON_CHOICES, catBg, materialIcon } from "../../../shared/category";
import { useCommand, useFinance } from "../../../shared/data";
import {
  ErrorLine,
  Field,
  fieldLabel,
  selectClass,
  submitClass,
  useSubmit,
} from "../../../shared/form";
import { ErrorCard } from "../../../shared/ui";
import { Row, SettingsSection } from "../list";

type Kind = "expense" | "income";
type Target = { id?: string; kind: Kind; parentId?: string } | null;

/** Категорії: дерево (верхній рівень і підкатегорії), іконки, кольори, архів; ліміти — у Бюджеті. */
export function CategoriesSection({ onNotice }: { onNotice(text: string): void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<Kind>("expense");
  const [target, setTarget] = useState<Target>(null);
  const cats = useCommand<Category[]>("finance.category.list", { kind, includeArchived: true });
  let body: ReactNode;
  if (cats.status === "error") {
    body = (
      <div className="p-4">
        <ErrorCard title={t("state.error")} message={cats.message} onRetry={cats.retry} />
      </div>
    );
  } else if (!cats.data) {
    body = (
      <div className="flex flex-col gap-3 p-4" aria-busy>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14" />
        ))}
      </div>
    );
  } else {
    const all = cats.data;
    const live = all.filter((c) => !c.archived);
    const top = live.filter((c) => !c.parentId || !live.some((p) => p.id === c.parentId));
    const children = (id: string) => live.filter((c) => c.parentId === id);
    const archived = all.filter((c) => c.archived);
    const row = (c: Category, child = false) => (
      <Row
        key={c.id}
        icon={<CategoryMark slot={c.colorSlot} icon={c.icon} className={cn(child && "ml-6")} />}
        title={c.name}
        subtitle={child ? t("settings.categories.child") : undefined}
        onClick={() => setTarget({ id: c.id, kind })}
      />
    );
    body = (
      <div className="flex flex-col gap-2">
        {top.length === 0 ? (
          <p className="t-body-md px-4 py-6 text-on-surface-variant">
            {t("settings.categories.empty")}
          </p>
        ) : (
          <div className="flex flex-col">
            {top.flatMap((c) => [row(c), ...children(c.id).map((ch) => row(ch, true))])}
          </div>
        )}
        <div className="flex flex-wrap gap-3 px-4 py-2">
          <Button variant="secondary" icon="add" onClick={() => setTarget({ kind })}>
            {t("settings.categories.add")}
          </Button>
        </div>
        {kind === "expense" && (
          <Row
            icon="savings"
            title={t("settings.categories.limits")}
            subtitle={t("settings.categories.limits.subtitle")}
            href={href({ tab: "budget", view: "month" })}
          />
        )}
        {archived.length > 0 && (
          <SettingsSection title={t("settings.archive")}>
            {archived.map((c) => row(c))}
          </SettingsSection>
        )}
      </div>
    );
  }
  return (
    <>
      <div className="px-4 pt-3 pb-1">
        <SegmentedControl
          block
          label={t("ops.kind")}
          value={kind}
          onChange={setKind}
          options={[
            { value: "expense", label: t("ops.expenses") },
            { value: "income", label: t("ops.incomes") },
          ]}
        />
      </div>
      {body}
      <Sheet
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title={t(target?.id ? "category.edit" : "category.new")}
        closeLabel={t("common.close")}
      >
        {target && cats.data && (
          <CategoryForm
            key={target.id ?? "new"}
            target={target}
            categories={cats.data}
            onDone={(text) => {
              setTarget(null);
              onNotice(text);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

function CategoryForm({
  target,
  categories,
  onDone,
}: {
  target: NonNullable<Target>;
  categories: Category[];
  onDone(text: string): void;
}) {
  const { t } = useI18n();
  const { mutate } = useFinance();
  const ids = useId();
  const prev = target.id ? (categories.find((c) => c.id === target.id) ?? null) : null;
  const [name, setName] = useState(prev?.name ?? "");
  const [icon, setIcon] = useState(prev?.icon ?? "category");
  const [slot, setSlot] = useState(prev?.colorSlot ?? (categories.length % 8) + 1);
  const [parentId, setParentId] = useState(prev?.parentId ?? target.parentId ?? "");
  const { busy, error, setError, run } = useSubmit(onDone);
  // Батьком може бути лише категорія верхнього рівня того самого типу, не сама й не її дочірня.
  const hasChildren = prev ? categories.some((c) => c.parentId === prev.id && !c.archived) : false;
  const parents = categories.filter(
    (c) => !c.archived && !c.parentId && c.id !== prev?.id && c.kind === target.kind,
  );
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError(t("category.invalid"));
    void run("saving the category", async () => {
      const fields = { name, icon, colorSlot: slot, parentId: parentId || null };
      if (prev) await mutate("finance.category.update", { id: prev.id, ...fields });
      else await mutate("finance.category.add", { ...fields, kind: target.kind });
      return t("category.saved");
    });
  };
  const archive = () =>
    prev &&
    void run("archiving the category", async () => {
      await mutate("finance.category.update", { id: prev.id, archived: !prev.archived });
      return t(prev.archived ? "category.restored" : "category.archivedDone");
    });
  return (
    <form onSubmit={save} className="flex flex-col gap-5 pb-2">
      <div className="flex items-center gap-3">
        <CategoryMark slot={slot} icon={icon} />
        <div className="min-w-0 flex-1">
          <Field id={`${ids}-name`} text={t("category.name")}>
            <Input
              id={`${ids}-name`}
              value={name}
              maxLength={60}
              autoFocus={!prev}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
        </div>
      </div>
      {!hasChildren && (
        <Field id={`${ids}-parent`} text={t("category.parent")}>
          <select
            id={`${ids}-parent`}
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            className={selectClass}
          >
            <option value="">{t("category.parent.none")}</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="flex flex-col gap-2">
        <fieldset className="flex flex-wrap gap-2">
          <legend className={cn(fieldLabel, "mb-2")}>{t("category.color")}</legend>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <label
              key={n}
              title={t("category.color.slot", { n })}
              className={cn(
                "flex size-11 cursor-pointer items-center justify-center rounded-full border-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
                slot === n ? "border-on-surface" : "border-transparent",
              )}
            >
              <input
                type="radio"
                name={`${ids}-color`}
                checked={slot === n}
                onChange={() => setSlot(n)}
                aria-label={t("category.color.slot", { n })}
                className="sr-only"
              />
              <span className={cn("size-7 rounded-full", catBg(n))} />
            </label>
          ))}
        </fieldset>
      </div>
      <div className="flex flex-col gap-2">
        <fieldset className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1">
          <legend className={cn(fieldLabel, "mb-2")}>{t("category.icon")}</legend>
          {CATEGORY_ICON_CHOICES.map((name) => {
            const on = materialIcon(icon) === name;
            return (
              <label
                key={name}
                title={name.replace(/_/g, " ")}
                className={cn(
                  "flex size-11 cursor-pointer items-center justify-center rounded-md transition-state has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
                  on
                    ? "bg-surface-highest text-on-surface"
                    : "text-on-surface-variant hover:bg-surface-high",
                )}
              >
                <input
                  type="radio"
                  name={`${ids}-icon`}
                  checked={on}
                  onChange={() => setIcon(name)}
                  aria-label={name.replace(/_/g, " ")}
                  className="sr-only"
                />
                <Icon name={name} size={20} />
              </label>
            );
          })}
        </fieldset>
      </div>
      <ErrorLine text={error} />
      <div className="flex gap-3">
        {prev && (
          <Button
            type="button"
            variant="secondary"
            icon={prev.archived ? "unarchive" : "archive"}
            onClick={archive}
            disabled={busy}
          >
            {t(prev.archived ? "category.restore" : "category.archive")}
          </Button>
        )}
        <button type="submit" disabled={busy} className={submitClass}>
          {t("tx.save")}
        </button>
      </div>
    </form>
  );
}
