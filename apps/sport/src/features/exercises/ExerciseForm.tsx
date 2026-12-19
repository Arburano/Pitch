import {
  EQUIPMENT,
  type ExerciseView,
  fromGrams,
  MUSCLE_GROUPS,
  type MuscleGroup,
  toGrams,
} from "@study/sport-module";
import { Button, Input, MetaLabel, Sheet } from "@study/ui";
import { type ReactNode, useEffect, useState } from "react";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage, useSport } from "../../shared/data";
import { capitalize, num } from "../../shared/format";
import { ChoiceChip, useWeight } from "../../shared/ui";

type Mechanic = "compound" | "isolation" | "";

interface Draft {
  name: string;
  nameUk: string;
  primary: MuscleGroup[];
  secondary: MuscleGroup[];
  equipment: string;
  mechanic: Mechanic;
  step: string;
  aliases: string;
  notes: string;
}

function draftOf(e: ExerciseView | null, name: string, unit: "kg" | "lb", locale: "uk" | "en") {
  return {
    name: e?.name ?? name,
    nameUk: e?.nameUk ?? "",
    primary: e?.primary ?? [],
    secondary: e?.secondary ?? [],
    equipment: e?.equipment ?? "",
    mechanic: (e?.mechanic as Mechanic | null) ?? "",
    step: e?.incrementG ? num(fromGrams(e.incrementG, unit), locale) : "",
    aliases: e?.aliases.join(", ") ?? "",
    notes: e?.notes ?? "",
  } satisfies Draft;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: контрол — дочірній елемент (Input обгортає input)
    <label className="flex flex-col gap-1.5">
      <MetaLabel>{label}</MetaLabel>
      {children}
    </label>
  );
}

/**
 * Своя вправа (створення / зміна) або надбудова бібліотечної: у бібліотечній змінюються лише
 * українська назва, крок, синоніми й нотатка (`sport.exercise.update` відхиляє інше).
 */
export function ExerciseForm({
  open,
  onClose,
  exercise,
  presetName = "",
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** null — нова своя вправа. */
  exercise: ExerciseView | null;
  presetName?: string;
  onSaved: (key: string) => void;
}) {
  const { t, locale } = useI18n();
  const { mutate } = useSport();
  const { unit, unitLabel } = useWeight();
  const [d, setD] = useState<Draft>(() => draftOf(exercise, presetName, unit, locale));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: скидаємо чернетку лише при відкритті
  useEffect(() => {
    if (open) {
      setD(draftOf(exercise, presetName, unit, locale));
      setError(null);
    }
  }, [open]);
  const library = exercise?.source === "library";
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const toggle = (k: "primary" | "secondary", m: MuscleGroup) =>
    setD((x) => {
      const has = x[k].includes(m);
      const next = has ? x[k].filter((y) => y !== m) : [...x[k], m];
      const other = k === "primary" ? "secondary" : "primary";
      return { ...x, [k]: next, [other]: has ? x[other] : x[other].filter((y) => y !== m) };
    });

  const save = async () => {
    setError(null);
    const name = d.name.trim();
    if (!library && name.length < 2) return setError(t("form.needName"));
    if (!library && d.primary.length === 0) return setError(t("form.needPrimary"));
    let incrementG: number | null = null;
    if (d.step.trim()) {
      const v = Number(d.step.replace(",", "."));
      if (!Number.isFinite(v) || v <= 0) return setError(t("form.badStep"));
      incrementG = toGrams(v, unit);
    }
    const common = {
      nameUk: d.nameUk.trim() || null,
      incrementG,
      aliases: d.aliases
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean),
      notes: d.notes.trim() || null,
    };
    const custom = {
      primary: d.primary,
      secondary: d.secondary,
      equipment: d.equipment || null,
      mechanic: d.mechanic || null,
    };
    setBusy(true);
    try {
      const out = exercise
        ? await mutate<ExerciseView>("sport.exercise.update", {
            key: exercise.key,
            ...common,
            ...(library ? {} : { name, ...custom }),
          })
        : await mutate<ExerciseView>("sport.exercise.add", { name, ...common, ...custom });
      onClose();
      onSaved(out.key);
    } catch (e) {
      console.error("sport: exercise save failed", e);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const muscleChips = (k: "primary" | "secondary") => (
    <div className="flex flex-wrap gap-2">
      {MUSCLE_GROUPS.filter((m) => m !== "obliques").map((m) => (
        <ChoiceChip
          key={m}
          label={capitalize(t(`muscle.${m}` as MessageKey))}
          selected={d[k].includes(m)}
          onClick={() => toggle(k, m)}
        />
      ))}
    </div>
  );

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={exercise ? t("form.edit") : t("form.new")}
      description={library ? t("form.libraryHint") : undefined}
      closeLabel={t("common.close")}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {!library && (
          <Field label={t("form.name")}>
            <Input value={d.name} onChange={(e) => set("name", e.target.value)} maxLength={80} />
          </Field>
        )}
        <Field label={t("form.nameUk")}>
          <Input value={d.nameUk} onChange={(e) => set("nameUk", e.target.value)} maxLength={80} />
        </Field>
        {!library && (
          <>
            <div className="flex flex-col gap-1.5">
              <MetaLabel>{t("form.primary")}</MetaLabel>
              {muscleChips("primary")}
            </div>
            <div className="flex flex-col gap-1.5">
              <MetaLabel>{t("form.secondary")}</MetaLabel>
              {muscleChips("secondary")}
            </div>
            <div className="flex flex-col gap-1.5">
              <MetaLabel>{t("form.equipment")}</MetaLabel>
              <div className="flex flex-wrap gap-2">
                {["", ...EQUIPMENT].map((eq) => (
                  <ChoiceChip
                    key={eq || "none"}
                    label={eq ? t(`eq.${eq}` as MessageKey) : t("form.none")}
                    selected={d.equipment === eq}
                    onClick={() => set("equipment", eq)}
                  />
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <MetaLabel>{t("form.mechanic")}</MetaLabel>
              <div className="flex flex-wrap gap-2">
                {(["", "compound", "isolation"] as const).map((m) => (
                  <ChoiceChip
                    key={m || "none"}
                    label={
                      m ? t(m === "compound" ? "card.compound" : "card.isolation") : t("form.none")
                    }
                    selected={d.mechanic === m}
                    onClick={() => set("mechanic", m)}
                  />
                ))}
              </div>
            </div>
          </>
        )}
        <Field label={t("form.step", { unit: unitLabel })}>
          <Input
            inputMode="decimal"
            value={d.step}
            placeholder={t("form.stepHint")}
            onChange={(e) => set("step", e.target.value)}
          />
        </Field>
        <Field label={t("form.aliases")}>
          <Input value={d.aliases} onChange={(e) => set("aliases", e.target.value)} />
        </Field>
        <Field label={t("form.notes")}>
          <textarea
            value={d.notes}
            maxLength={2000}
            rows={3}
            onChange={(e) => set("notes", e.target.value)}
            className="t-body-md rounded-md border border-outline-variant bg-surface px-3 py-2 text-on-surface outline-none focus:border-outline"
          />
        </Field>
        {error && (
          <p role="alert" className="t-body-md text-danger">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={busy}
          className="h-12! rounded-full! bg-accent! text-on-accent! hover:brightness-110"
        >
          {t("common.save")}
        </Button>
      </form>
    </Sheet>
  );
}
