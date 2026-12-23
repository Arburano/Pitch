import {
  calcPlates,
  type ExerciseView,
  type MuscleGroup,
  type SportSettings,
  toGrams,
} from "@study/sport-module";
import { Button, cn, Icon, Input, Sheet, Skeleton } from "@study/ui";
import { useEffect, useState } from "react";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { ExerciseThumb } from "../../shared/Figure";
import { clock } from "../../shared/format";
import { useNames } from "../../shared/hooks";
import { BigButton, useWeight } from "../../shared/ui";
import { type RestTimer, restLeftS } from "./logic";

// ── Таймер відпочинку ──

/** Залишок відпочинку: велике число й смуга, що коротшає. */
export function RestClock({
  timer,
  now,
  small,
}: {
  timer: RestTimer;
  now: number;
  small?: boolean;
}) {
  const { t } = useI18n();
  const left = restLeftS(timer, now);
  const frac = timer.totalS > 0 ? Math.min(1, left / timer.totalS) : 0;
  return (
    <div className="flex flex-col gap-4 text-center">
      <div
        role="timer"
        aria-label={t("rest.left", { time: clock(left) })}
        className={cn("tabular-nums", small ? "t-sp-timer-sm" : "t-sp-timer")}
      >
        {clock(left)}
      </div>
      <div aria-hidden className="h-2.5 overflow-hidden rounded-full bg-surface-high">
        <div
          className="rest-bar h-full origin-left rounded-full bg-primary"
          style={{ transform: `scaleX(${frac})` }}
        />
      </div>
    </div>
  );
}

export function RestButtons({ onMinus, onPlus }: { onMinus: () => void; onPlus: () => void }) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <BigButton outline onClick={onMinus} aria-label={t("rest.minusAria")}>
        {t("rest.minus")}
      </BigButton>
      <BigButton outline onClick={onPlus} aria-label={t("rest.plusAria")}>
        {t("rest.plus")}
      </BigButton>
    </div>
  );
}

// ── Диски ──

/** «80 кг = гриф 20 + на бік 25 · 5» (рядок над степерами й у правій колонці). */
export function usePlatesLine(settings: SportSettings | undefined) {
  const { t } = useI18n();
  const { w, unitLabel } = useWeight();
  return (loadG: number | null) => {
    if (!settings || loadG === null) return null;
    const r = calcPlates(loadG, settings.barG, settings.plates, settings.units);
    const side = r.perSide.length ? r.perSide.map((g) => w(g)).join(" + ") : "0";
    return t("plates.line", {
      bar: w(r.barG),
      side: `${side} ${unitLabel}`,
    });
  };
}

const BAR_CHOICES_G = { kg: [20_000, 15_000, 10_000], lb: [20_412, 15_876, 11_340] } as const;

export function PlatesPanel({
  loadG,
  settings,
  onApply,
}: {
  loadG: number;
  settings: SportSettings;
  /** Записати досяжну вагу в поточний підхід. */
  onApply?: (g: number) => void;
}) {
  const { t } = useI18n();
  const { mutate } = useSport();
  const { w, unitLabel } = useWeight();
  const [error, setError] = useState<string | null>(null);
  const r = calcPlates(loadG, settings.barG, settings.plates, settings.units);
  const sideKg = (r.achievedG - r.barG) / 2;
  const save = (key: "plates" | "barG", value: unknown) =>
    mutate("sport.settings.set", { key, value }).catch((e: unknown) => setError(errorMessage(e)));
  const maxPlate = Math.max(1, ...settings.plates.map((p) => p.weightG));
  return (
    <div className="flex flex-col gap-4">
      <p className="t-body-md text-on-surface-variant">
        {t("plates.sub", { bar: `${w(r.barG)} ${unitLabel}`, side: `${w(sideKg)} ${unitLabel}` })}
      </p>
      {!r.exact && (
        <p className="t-body-md rounded-md bg-surface-high px-3 py-2">
          {t(r.reason === "below_bar" ? "plates.below" : "plates.rounded", {
            load: `${w(r.achievedG)} ${unitLabel}`,
          })}
        </p>
      )}
      {/* Схема штанги: диски на кожен бік за розміром (дзеркально). */}
      <div className="flex h-28 items-center justify-center" aria-hidden>
        <span className="h-2 w-10 rounded-l-full bg-surface-bright" />
        <div className="flex h-full flex-row-reverse items-center gap-0.5">
          {r.perSide.map((g, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: однакові диски на боці розрізняються лише місцем
            <Plate key={`l${i}-${g}`} g={g} max={maxPlate} />
          ))}
        </div>
        <span className="h-6 w-6 rounded-sm bg-surface-highest" />
        <span className="h-2 w-12 bg-surface-bright" />
        <span className="h-6 w-6 rounded-sm bg-surface-highest" />
        <div className="flex h-full items-center gap-0.5">
          {r.perSide.map((g, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: однакові диски на боці розрізняються лише місцем
            <Plate key={`r${i}-${g}`} g={g} max={maxPlate} />
          ))}
        </div>
        <span className="h-2 w-10 rounded-r-full bg-surface-bright" />
      </div>
      <p className="t-title-md text-center tabular-nums">
        {r.perSide.length ? r.perSide.map((g) => w(g)).join(" + ") : t("plates.none")}
      </p>
      <div className="flex flex-col gap-2">
        <span className="t-label-sm text-on-surface-variant">{t("plates.available")}</span>
        <div className="grid grid-cols-5 gap-2">
          {settings.plates.map((p, i) => {
            const on = p.enabled !== false;
            return (
              <button
                key={p.weightG}
                type="button"
                aria-pressed={on}
                aria-label={t(on ? "plates.disable" : "plates.enable", { w: w(p.weightG) })}
                onClick={() =>
                  void save(
                    "plates",
                    settings.plates.map((x, j) => (j === i ? { ...x, enabled: !on } : x)),
                  )
                }
                className={cn(
                  "h-11 rounded-md t-label-lg tabular-nums transition-state",
                  on
                    ? "bg-on-surface text-bg"
                    : "border border-outline-variant text-on-surface-muted line-through",
                )}
              >
                {w(p.weightG)}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <span className="t-label-sm text-on-surface-variant">{t("plates.bar")}</span>
        <div className="flex gap-2">
          {BAR_CHOICES_G[settings.units].map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={settings.barG === g}
              onClick={() => void save("barG", g)}
              className={cn(
                "h-11 flex-1 rounded-md t-label-lg tabular-nums transition-state",
                settings.barG === g ? "bg-on-surface text-bg" : "bg-surface-high text-on-surface",
              )}
            >
              {w(g)} {unitLabel}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="t-body-md text-danger">{error}</p>}
      {onApply && (
        <BigButton onClick={() => onApply(r.achievedG)}>
          {t("plates.apply", { load: w(r.achievedG) })}
        </BigButton>
      )}
    </div>
  );
}

function Plate({ g, max }: { g: number; max: number }) {
  const h = 30 + Math.round((g / max) * 70);
  return <span className="w-3 rounded-sm bg-on-surface" style={{ height: `${h}%` }} />;
}

export function PlatesSheet({
  open,
  onClose,
  loadG,
  settings,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  loadG: number;
  settings: SportSettings | undefined;
  onApply: (g: number) => void;
}) {
  const { t } = useI18n();
  const { w, unitLabel } = useWeight();
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("plates.title", { load: `${w(loadG)} ${unitLabel}` })}
      closeLabel={t("common.close")}
    >
      {settings ? (
        <PlatesPanel
          loadG={loadG}
          settings={settings}
          onApply={(g) => {
            onApply(g);
            onClose();
          }}
        />
      ) : (
        <Skeleton className="h-64" />
      )}
    </Sheet>
  );
}

// ── Замінити вправу ──

interface SearchResult {
  total: number;
  items: ExerciseView[];
}

export function SwapSheet({
  open,
  onClose,
  current,
  onPick,
  title,
}: {
  open: boolean;
  onClose: () => void;
  current: ExerciseView | undefined;
  onPick: (key: string) => void;
  title?: string;
}) {
  const { t } = useI18n();
  const { ex } = useNames();
  const [q, setQ] = useState("");
  useEffect(() => {
    if (open) setQ("");
  }, [open]);
  const muscles: MuscleGroup[] = current?.primary ?? [];
  const res = useCommand<SearchResult>(
    "sport.exercise.search",
    open ? { q, ...(q ? {} : muscles.length ? { muscle: muscles } : {}), limit: 30 } : null,
  );
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title ?? t("swap.title")}
      description={current ? ex(current) : undefined}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-3">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("swap.search")}
          aria-label={t("swap.search")}
        />
        {!q && muscles.length > 0 && (
          <p className="t-body-md text-on-surface-variant">
            {t("swap.same", {
              muscles: muscles.map((m) => t(`muscle.${m}` as MessageKey)).join(", "),
            })}
          </p>
        )}
        {res.status === "loading" && <Skeleton className="h-40" />}
        {res.status === "error" && <p className="t-body-md text-danger">{res.message}</p>}
        {res.data?.items.length === 0 && (
          <p className="t-body-md text-on-surface-variant">{t("swap.empty")}</p>
        )}
        <ul className="flex flex-col gap-1">
          {res.data?.items
            .filter((e) => e.key !== current?.key)
            .map((e) => (
              <li key={e.key}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(e.key);
                    onClose();
                  }}
                  className="flex min-h-14 w-full items-center gap-3 rounded-md px-2 text-left transition-state hover:bg-surface-high"
                >
                  <ExerciseThumb exercise={e} className="size-14" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="t-title-md truncate">{ex(e)}</span>
                    <span className="t-body-md truncate text-on-surface-variant">
                      {[e.name !== ex(e) ? e.name : null, e.equipment].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  <Icon name="chevron_right" className="text-on-surface-variant" />
                </button>
              </li>
            ))}
        </ul>
      </div>
    </Sheet>
  );
}

// ── Нотатка до вправи ──

export function NoteSheet({
  open,
  onClose,
  exercise,
}: {
  open: boolean;
  onClose: () => void;
  exercise: ExerciseView | undefined;
}) {
  const { t } = useI18n();
  const { mutate } = useSport();
  const { ex } = useNames();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setText(exercise?.notes ?? "");
      setError(null);
    }
  }, [open, exercise]);
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("note.title")}
      description={exercise ? ex(exercise) : undefined}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          maxLength={2000}
          aria-label={t("note.title")}
          placeholder={t("note.placeholder")}
          className="t-body-lg w-full rounded-md border border-outline-variant bg-surface-high p-3 text-on-surface outline-none focus:border-outline"
        />
        {error && <p className="t-body-md text-danger">{error}</p>}
        <Button
          className="h-12!"
          disabled={!exercise}
          onClick={() =>
            exercise &&
            void mutate("sport.exercise.update", { key: exercise.key, notes: text.trim() || null })
              .then(onClose)
              .catch((e: unknown) => setError(errorMessage(e)))
          }
        >
          {t("common.save")}
        </Button>
      </div>
    </Sheet>
  );
}

// ── Меню сесії ──

export interface MenuAction {
  id: string;
  icon: string;
  label: string;
  danger?: boolean;
  onClick: () => void;
}

export function MenuSheet({
  open,
  onClose,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  actions: MenuAction[];
}) {
  const { t } = useI18n();
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("session.menu")}
      closeLabel={t("common.close")}
    >
      <ul className="flex flex-col">
        {actions.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => {
                onClose();
                a.onClick();
              }}
              className={cn(
                "flex min-h-12 w-full items-center gap-3 rounded-md px-2 text-left t-body-lg transition-state hover:bg-surface-high",
                a.danger && "text-danger",
              )}
            >
              <Icon name={a.icon} />
              {a.label}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** Вага з поля вводу («82,5») у грами; null — не число. */
export function parseWeight(text: string, unit: "kg" | "lb"): number | null {
  const v = Number(text.replace(",", ".").trim());
  if (!Number.isFinite(v) || v < 0 || v > 2000) return null;
  return toGrams(v, unit);
}
