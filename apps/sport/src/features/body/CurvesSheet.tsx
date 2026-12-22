import { Button, IconButton, Sheet } from "@study/ui";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import {
  type Curve,
  curvesProblem,
  MAX_DEG,
  MIN_DEG,
  type Posture,
  type Slouch,
  savePosture,
  slouchOf,
  VERTEBRAE,
  withSlouch,
} from "../../shared/posture";
import { Segments } from "../../shared/studio";
import { BigButton, Section, Stepper } from "../../shared/ui";

type Row = Curve & { id: number };
let nextId = 0;
const row = (c: Curve): Row => ({ ...c, id: ++nextId });

function Vertebra({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="t-body-md text-on-surface-variant">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="t-body-lg h-11 rounded-md border border-outline-variant bg-surface px-3"
      >
        {VERTEBRAE.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
}

/** Дуги хребта з опису знімка й сутулість. Зберігається лише на пристрої. */
export function CurvesSheet({
  open,
  own,
  onClose,
}: {
  open: boolean;
  own: Posture | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[]>([]);
  const [slouch, setSlouch] = useState<Slouch>("none");
  // biome-ignore lint/correctness/useExhaustiveDependencies: чернетка заповнюється лише при відкритті
  useEffect(() => {
    if (!open) return;
    setRows((own?.curves ?? [{ from: "T5", to: "T11", deg: 20, side: "r" }]).map(row));
    setSlouch(own ? slouchOf(own) : "none");
  }, [open]);
  const patch = (id: number, p: Partial<Curve>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const problem = curvesProblem(rows);
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("body.edit.title")}
      description={t("body.edit.hint")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-7">
        {rows.map((r, i) => (
          <Section
            key={r.id}
            title={t("body.edit.curve", { n: i + 1 })}
            aside={
              <IconButton
                icon="delete"
                label={t("body.edit.remove", { n: i + 1 })}
                onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
              />
            }
          >
            <div className="flex gap-3">
              <Vertebra
                label={t("body.edit.from")}
                value={r.from}
                onChange={(from) => patch(r.id, { from })}
              />
              <Vertebra
                label={t("body.edit.to")}
                value={r.to}
                onChange={(to) => patch(r.id, { to })}
              />
            </div>
            <Stepper
              value={`${r.deg}°`}
              caption={t("body.edit.deg")}
              onDec={() => patch(r.id, { deg: Math.max(MIN_DEG, r.deg - 1) })}
              onInc={() => patch(r.id, { deg: Math.min(MAX_DEG, r.deg + 1) })}
              decLabel={t("body.edit.degLess")}
              incLabel={t("body.edit.degMore")}
            />
            <Segments
              onPlaster
              label={t("body.edit.side")}
              value={r.side}
              onChange={(side) => patch(r.id, { side })}
              options={[
                { value: "l", label: t("body.edit.left") },
                { value: "r", label: t("body.edit.right") },
              ]}
            />
          </Section>
        ))}
        {rows.length < 4 && (
          <Button
            variant="ghost"
            icon="add"
            className="h-11! self-start"
            onClick={() =>
              setRows((rs) => [
                ...rs,
                row({ from: rs.at(-1)?.to ?? "T5", to: "L4", deg: 20, side: "l" }),
              ])
            }
          >
            {t("body.edit.add")}
          </Button>
        )}
        <Section title={t("body.slouch")}>
          <Segments
            onPlaster
            label={t("body.slouch")}
            value={slouch}
            onChange={setSlouch}
            options={[
              { value: "none", label: t("body.slouch.none") },
              { value: "some", label: t("body.slouch.some") },
              { value: "strong", label: t("body.slouch.strong") },
            ]}
          />
        </Section>
        {problem && (
          <p role="alert" className="t-body-md text-danger">
            {t(problem === "order" ? "body.edit.order" : "body.edit.overlap")}
          </p>
        )}
        <p className="t-body-md text-on-surface-variant">{t("body.private")}</p>
        <div className="flex gap-2.5">
          {own && (
            <BigButton
              outline
              className="flex-1"
              onClick={() => {
                savePosture(null);
                onClose();
              }}
            >
              {t("body.edit.reset")}
            </BigButton>
          )}
          <BigButton
            className="flex-1"
            disabled={problem !== null}
            onClick={() => {
              savePosture(
                withSlouch(
                  rows.map(({ id: _, ...c }) => c),
                  slouch,
                ),
              );
              onClose();
            }}
          >
            {t("common.save")}
          </BigButton>
        </div>
      </div>
    </Sheet>
  );
}
