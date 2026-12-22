import type { PlanDayView, PlanDetail, PlanItemView } from "@study/sport-module";
import { Button, cn, Icon, Input, Sheet } from "@study/ui";
import { useEffect, useState } from "react";
import { go } from "../../app/route";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage, useSport } from "../../shared/data";
import { clock, num, weekdayName } from "../../shared/format";
import { localName, useNames } from "../../shared/hooks";
import { ChoiceChip, Section, Stepper, useWeight } from "../../shared/ui";
import {
  checkForm,
  formToPatch,
  type ItemForm,
  itemToForm,
  type LoadKind,
  type RuleKind,
  type Technique,
} from "./logic";

const TECHNIQUES: readonly Technique[] = ["normal", "amrap", "dropset", "rest-pause", "myo-reps"];
const LOADS: readonly LoadKind[] = ["none", "weight", "percent1rm", "bodyweight"];
const RULES: readonly RuleKind[] = ["plan", "double", "linear", "rir", "none"];

const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Степер для значення, що може бути порожнім: «–» → перше натискання ставить `start`. */
function NullableStepper({
  value,
  caption,
  label,
  min,
  max,
  start,
  step = 1,
  format = String,
  onChange,
}: {
  value: number | null;
  caption: string;
  label: string;
  min: number;
  max: number;
  start: number;
  step?: number;
  format?: (n: number) => string;
  onChange: (v: number | null) => void;
}) {
  const { t } = useI18n();
  return (
    <Stepper
      compact
      value={value === null ? "–" : format(value)}
      caption={caption}
      decLabel={t("item.dec", { field: label })}
      incLabel={t("item.inc", { field: label })}
      onDec={() => onChange(value === null ? start : value - step < min ? null : value - step)}
      onInc={() => onChange(value === null ? start : clampN(value + step, min, max))}
    />
  );
}

function parseNum(s: string): number | null {
  const v = Number(s.replace(",", ".").trim());
  return s.trim() === "" || !Number.isFinite(v) ? null : v;
}

/** Шторка вправи дня (екран 9): підходи, повтори, RIR, відпочинок, техніка, вага, правило. */
export function ItemSheet({
  item,
  plan,
  onClose,
}: {
  item: PlanItemView | null;
  plan: PlanDetail;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const { mutate, readOnly } = useSport();
  const { unit, unitLabel } = useWeight();
  const [form, setForm] = useState<ItemForm | null>(null);
  const [loadText, setLoadText] = useState("");
  const [incText, setIncText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: форма заповнюється при відкритті іншого пункту
  useEffect(() => {
    if (!item) return;
    const f = itemToForm(item, unit);
    setForm(f);
    setLoadText(f.loadValue === null ? "" : num(f.loadValue, locale));
    setIncText(f.increment === null ? "" : num(f.increment, locale));
    setError(null);
    setBusy(false);
  }, [item?.id]);
  const set = (patch: Partial<ItemForm>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const planRule = plan.progression?.type ?? "none";

  const save = () => {
    if (!item || !form) return;
    const problem = checkForm(form);
    if (problem) {
      setError(t(`item.bad.${problem}` as MessageKey));
      return;
    }
    setBusy(true);
    mutate("sport.plan.item.update", { id: item.id, ...formToPatch(form, unit) })
      .then(onClose)
      .catch((e: unknown) => {
        setError(errorMessage(e));
        setBusy(false);
      });
  };

  return (
    <Sheet
      open={item !== null}
      onOpenChange={(o) => !o && onClose()}
      title={item ? ex(item, item.exerciseKey) : ""}
      description={t("plan.itemMenuHint")}
      closeLabel={t("common.close")}
    >
      {item && form && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-2">
            <Stepper
              compact
              value={String(form.sets)}
              caption={t("item.sets")}
              decLabel={t("item.dec", { field: t("item.sets") })}
              incLabel={t("item.inc", { field: t("item.sets") })}
              onDec={() => set({ sets: clampN(form.sets - 1, 1, 10) })}
              onInc={() => set({ sets: clampN(form.sets + 1, 1, 10) })}
            />
            <NullableStepper
              value={form.restS}
              caption={t("item.rest")}
              label={t("item.rest")}
              min={0}
              max={900}
              start={90}
              step={15}
              format={clock}
              onChange={(v) => set({ restS: v })}
            />
            {item.durationMinS === null && (
              <>
                <NullableStepper
                  value={form.repsMin}
                  caption={t("item.repsMin")}
                  label={t("item.repsMin")}
                  min={0}
                  max={100}
                  start={8}
                  onChange={(v) => set({ repsMin: v })}
                />
                <NullableStepper
                  value={form.repsMax}
                  caption={t("item.repsMax")}
                  label={t("item.repsMax")}
                  min={0}
                  max={100}
                  start={12}
                  onChange={(v) => set({ repsMax: v })}
                />
              </>
            )}
            <NullableStepper
              value={form.rirMin}
              caption={t("item.rirMin")}
              label={t("item.rirMin")}
              min={0}
              max={10}
              start={2}
              onChange={(v) => set({ rirMin: v })}
            />
            <NullableStepper
              value={form.rirMax}
              caption={t("item.rirMax")}
              label={t("item.rirMax")}
              min={0}
              max={10}
              start={2}
              onChange={(v) => set({ rirMax: v })}
            />
            <Stepper
              compact
              value={String(form.warmupSets)}
              caption={t("item.warmups")}
              decLabel={t("item.dec", { field: t("item.warmups") })}
              incLabel={t("item.inc", { field: t("item.warmups") })}
              onDec={() => set({ warmupSets: clampN(form.warmupSets - 1, 0, 5) })}
              onInc={() => set({ warmupSets: clampN(form.warmupSets + 1, 0, 5) })}
            />
          </div>
          <Section title={t("item.technique")}>
            <div className="flex flex-wrap gap-2">
              {TECHNIQUES.map((x) => (
                <ChoiceChip
                  key={x}
                  label={t(`technique.${x}` as MessageKey)}
                  selected={form.technique === x}
                  onClick={() => set({ technique: x })}
                />
              ))}
            </div>
          </Section>
          <Section title={t("item.load")}>
            <div className="flex flex-wrap gap-2">
              {LOADS.map((x) => (
                <ChoiceChip
                  key={x}
                  label={t(`item.load.${x}` as MessageKey)}
                  selected={form.loadKind === x}
                  onClick={() => set({ loadKind: x })}
                />
              ))}
            </div>
            {(form.loadKind === "weight" || form.loadKind === "percent1rm") && (
              <Input
                inputMode="decimal"
                value={loadText}
                aria-label={form.loadKind === "weight" ? unitLabel : "%"}
                placeholder={form.loadKind === "weight" ? unitLabel : t("item.load.percentHint")}
                onChange={(e) => {
                  setLoadText(e.target.value);
                  set({ loadValue: parseNum(e.target.value) });
                }}
              />
            )}
          </Section>
          <Section title={t("item.rule")}>
            <div className="flex flex-wrap gap-2">
              {RULES.map((x) => (
                <ChoiceChip
                  key={x}
                  label={
                    x === "plan"
                      ? t("item.rule.plan", {
                          rule: t(`rule.${planRule}Long` as MessageKey),
                        })
                      : t(`rule.${x}` as MessageKey)
                  }
                  selected={form.rule === x}
                  onClick={() => set({ rule: x })}
                />
              ))}
            </div>
            {(form.rule === "double" || form.rule === "linear") && (
              <Input
                inputMode="decimal"
                value={incText}
                aria-label={t("item.step", { unit: unitLabel })}
                placeholder={t("item.step", { unit: unitLabel })}
                onChange={(e) => {
                  setIncText(e.target.value);
                  set({ increment: parseNum(e.target.value) });
                }}
              />
            )}
          </Section>
          <Section title={t("item.notes")}>
            <textarea
              value={form.notes}
              maxLength={300}
              rows={2}
              aria-label={t("item.notes")}
              onChange={(e) => set({ notes: e.target.value })}
              className="t-body-md w-full resize-none rounded-md border border-outline-variant bg-surface p-3 text-on-surface outline-none focus:border-outline"
            />
          </Section>
          {error && (
            <p role="alert" className="t-body-md text-danger">
              {error}
            </p>
          )}
          <Button
            variant="primary"
            className="h-(--sp-btn)! rounded-2xl!"
            disabled={busy || readOnly}
            onClick={save}
          >
            {t("common.save")}
          </Button>
        </div>
      )}
    </Sheet>
  );
}

/** Шторка дня: назва (мовою інтерфейсу) і день тижня. */
export function DaySheet({
  day,
  plan,
  open,
  onClose,
}: {
  day: PlanDayView;
  plan: PlanDetail;
  open: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useSport();
  const [name, setName] = useState(localName(day, locale));
  const [weekday, setWeekday] = useState<number | null>(day.weekday);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: скидаємо при відкритті
  useEffect(() => {
    if (!open) return;
    setName(localName(day, locale));
    setWeekday(day.weekday);
    setError(null);
    setConfirmDelete(false);
  }, [open]);
  const canDelete = plan.days.length > 1 && plan.status !== "archived";
  const remove = () => {
    if (!confirmDelete) return setConfirmDelete(true);
    mutate("sport.plan.day.delete", { id: day.id })
      .then(() => {
        onClose();
        go({ tab: "plan", dayId: null, ...(plan.status === "active" ? {} : { planId: plan.id }) });
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  };
  const taken = new Set(plan.days.filter((d) => d.id !== day.id).map((d) => d.weekday));
  const save = () => {
    const v = name.trim();
    if (!v) return setError(t("day.needName"));
    mutate("sport.plan.day.update", {
      id: day.id,
      ...(locale === "uk" ? { nameUk: v.slice(0, 40) } : { name: v.slice(0, 40) }),
      weekday,
    })
      .then(onClose)
      .catch((e: unknown) => setError(errorMessage(e)));
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("day.edit")}
      description={t("plan.itemMenuHint")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-5">
        <Section title={t("day.name")}>
          <Input
            value={name}
            maxLength={40}
            aria-label={t("day.name")}
            onChange={(e) => setName(e.target.value)}
          />
        </Section>
        <Section title={t("day.weekday")}>
          <div className="flex flex-wrap gap-2">
            <ChoiceChip
              label={t("day.weekday.none")}
              selected={weekday === null}
              onClick={() => setWeekday(null)}
            />
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <ChoiceChip
                key={d}
                label={weekdayName(d, locale)}
                selected={weekday === d}
                disabled={taken.has(d)}
                onClick={() => setWeekday(d)}
              />
            ))}
          </div>
        </Section>
        {error && (
          <p role="alert" className="t-body-md text-danger">
            {error}
          </p>
        )}
        <Button
          variant="primary"
          className="h-(--sp-btn)! rounded-2xl!"
          disabled={readOnly}
          onClick={save}
        >
          {t("common.save")}
        </Button>
        {canDelete && (
          <div className="flex flex-col gap-1">
            <Button
              variant="ghost"
              icon="delete"
              className="h-(--sp-btn)! rounded-2xl! text-danger!"
              disabled={readOnly}
              onClick={remove}
            >
              {confirmDelete ? t("day.deleteConfirm") : t("day.delete")}
            </Button>
            {confirmDelete && (
              <span className="t-body-md text-center text-on-surface-variant">
                {t("day.deleteHint")}
              </span>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** «⋯» плану: перейменувати, зробити активним, архівувати / повернути, новий план. */
export function PlanMenu({
  plan,
  open,
  onClose,
}: {
  plan: PlanDetail;
  open: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { mutate, readOnly } = useSport();
  const [name, setName] = useState(localName(plan, locale));
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: скидаємо при відкритті
  useEffect(() => {
    if (!open) return;
    setName(localName(plan, locale));
    setRenaming(false);
    setError(null);
  }, [open]);
  const run = (id: string, input: unknown, then?: () => void) =>
    mutate(id, input)
      .then(() => {
        onClose();
        then?.();
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  const row =
    "flex min-h-12 w-full items-center gap-3 rounded-md px-2 text-left t-body-lg transition-state hover:bg-surface-high disabled:opacity-40";
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={localName(plan, locale)}
      description={t(`plan.status.${plan.status}` as MessageKey)}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col">
        {renaming ? (
          <div className="flex flex-col gap-2 pb-3">
            <Input
              value={name}
              maxLength={80}
              aria-label={t("planMenu.name")}
              onChange={(e) => setName(e.target.value)}
            />
            <Button
              variant="primary"
              disabled={readOnly || !name.trim()}
              onClick={() =>
                void run("sport.plan.update", {
                  id: plan.id,
                  ...(locale === "uk" ? { nameUk: name.trim() } : { name: name.trim() }),
                })
              }
            >
              {t("common.save")}
            </Button>
          </div>
        ) : (
          <button
            type="button"
            className={row}
            disabled={readOnly}
            onClick={() => setRenaming(true)}
          >
            <Icon name="edit" />
            {t("planMenu.rename")}
          </button>
        )}
        {plan.status !== "active" && (
          <button
            type="button"
            className={row}
            disabled={readOnly}
            onClick={() =>
              void run("sport.plan.activate", { id: plan.id }, () =>
                go({ tab: "plan", dayId: null }),
              )
            }
          >
            <Icon name="play_circle" />
            {t("preview.activate")}
          </button>
        )}
        {plan.status === "archived" ? (
          <button
            type="button"
            className={row}
            disabled={readOnly}
            onClick={() => void run("sport.plan.archive", { id: plan.id, archived: false })}
          >
            <Icon name="unarchive" />
            {t("planMenu.restore")}
          </button>
        ) : (
          <button
            type="button"
            className={cn(row, "text-danger")}
            disabled={readOnly}
            onClick={() =>
              void run("sport.plan.archive", { id: plan.id }, () =>
                go({ tab: "plan", dayId: null }),
              )
            }
          >
            <Icon name="inventory_2" />
            {t("planMenu.archive")}
          </button>
        )}
        <button
          type="button"
          className={row}
          onClick={() => {
            onClose();
            go({ tab: "plan-new" });
          }}
        >
          <Icon name="add" />
          {t("new.title")}
        </button>
        {error && <p className="t-body-md text-danger">{error}</p>}
      </div>
    </Sheet>
  );
}
