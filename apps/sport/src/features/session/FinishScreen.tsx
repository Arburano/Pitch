import type { TodayResult, WorkoutDetail } from "@study/sport-module";
import {
  Button,
  cn,
  EmptyState,
  Icon,
  IconButton,
  ScreenShell,
  Skeleton,
  useLayoutClass,
} from "@study/ui";
import { type ReactNode, useEffect, useState } from "react";
import { go } from "../../app/route";
import { useI18n } from "../../i18n";
import { errorMessage, useCommand, useSport } from "../../shared/data";
import { minutes, shortDate } from "../../shared/format";
import { useExercises, useNames, useNow } from "../../shared/hooks";
import { topPr, usePrText } from "../../shared/prs";
import { ErrorCard, IconTile, Section, Tile, useWeight } from "../../shared/ui";
import { REST_KEY } from "./logic";

interface ListResult {
  items: { id: string; dayId: string | null; status: string; volume: number }[];
}

/** Екран 7 — завершення: підсумок, рекорди, RPE сесії, нотатка → `sport.workout.finish`. */
export function FinishScreen() {
  const { t, locale } = useI18n();
  const layout = useLayoutClass();
  const { mutate, restAlarm } = useSport();
  const today = useCommand<TodayResult>("sport.workout.today", {});
  // Після «Зберегти» тренування вже не активне — тримаємо id, щоб не читати «активне» знову.
  const [id, setId] = useState<string | null>(null);
  const activeId = today.data?.active?.id ?? null;
  useEffect(() => {
    if (activeId) setId(activeId);
  }, [activeId]);
  const q = useCommand<WorkoutDetail>("sport.workout.get", id ? { id } : null);
  const d = q.data;
  const list = useCommand<ListResult>(
    "sport.workout.list",
    d?.workout.planId ? { planId: d.workout.planId, status: "done", limit: 30 } : null,
  );
  const now = useNow(30_000);
  const [rpe, setRpe] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ton, tonLabel } = useWeight();
  const { ex } = useNames();
  const prText = usePrText();
  const exercises = useExercises(d?.exercises.map((e) => e.exerciseKey) ?? []);

  const back = (
    <IconButton
      icon="arrow_back"
      label={t("finish.continue")}
      onClick={() => go({ tab: "session" })}
    />
  );
  if (q.status === "error" || (today.data && !activeId && !id)) {
    return (
      <ScreenShell
        header={{ title: t("finish.title"), back }}
        primary={
          <EmptyState
            icon="flag"
            title={t("session.none")}
            action={
              <Button variant="secondary" onClick={() => go({ tab: "train" })}>
                {t("nav.train")}
              </Button>
            }
          />
        }
      />
    );
  }
  if (!d) {
    return (
      <ScreenShell
        header={{ title: t("finish.title"), back }}
        immersive
        primary={
          <div className="flex flex-col gap-4" aria-busy>
            <Skeleton className="mx-auto size-20 rounded-full" />
            <Skeleton className="h-24" />
            <Skeleton className="h-40" />
          </div>
        }
      />
    );
  }

  const w = d.workout;
  const durationMs = (w.endedAt ?? now) - (w.startedAt ?? now);
  const prev = list.data?.items.find((x) => x.dayId === w.dayId && x.id !== w.id);
  const change =
    prev && prev.volume > 0 ? Math.round(((d.volume - prev.volume) / prev.volume) * 100) : null;
  const sets = d.exercises.flatMap((e) => e.sets);
  const byExercise = new Map<string, (typeof d.prs)[number][]>();
  for (const p of d.prs)
    byExercise.set(p.exerciseKey, [...(byExercise.get(p.exerciseKey) ?? []), p]);
  const prs = [...byExercise.entries()].flatMap(([key, list]) => {
    const pr = topPr(list);
    return pr ? [{ key, pr }] : [];
  });
  const plannedItems = today.data?.active?.id === w.id ? (today.data.day?.items ?? []) : [];
  const untouched = plannedItems.filter(
    (it) => !d.exercises.some((e) => e.sets.some((s) => s.planItemId === it.id)),
  ).length;
  const week =
    today.data?.week && today.data.plan
      ? t("train.week", {
          week: w.weekIndex ?? today.data.week.week,
          of: today.data.plan.lengthWeeks,
        })
      : null;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await mutate("sport.workout.finish", { rpe, note: note.trim() || null });
      globalThis.localStorage?.removeItem(REST_KEY);
      restAlarm.cancel();
      restAlarm.workout(null);
      globalThis.localStorage?.removeItem(`sport.session.${w.id}`);
      go({ tab: "train" });
    } catch (e) {
      console.error("sport: finish failed", e);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const summary = (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-center gap-3 pt-2 text-center">
        <span className="flex size-20 items-center justify-center rounded-full bg-accent text-on-accent">
          <Icon name="check" size={24} />
        </span>
        <h2 className="t-headline-lg">{t("finish.done", { name: w.title })}</h2>
        <p className="t-body-md text-on-surface-variant">
          {[shortDate(w.localDate, locale), t("unit.min", { n: minutes(durationMs) }), week]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Tile label={t("finish.sets")} value={d.setCount} />
        <Tile
          label={t("finish.volume")}
          value={ton(d.volume)}
          unit={tonLabel}
          caption={change !== null ? `${change > 0 ? "+" : ""}${change} %` : undefined}
        />
        <Tile label={t("finish.prs")} value={prs.length} accent={prs.length > 0} />
      </div>
      {prs.length > 0 && (
        <Section title={t("finish.prsTitle")}>
          <ul className="flex flex-col gap-3">
            {prs.map(({ key, pr }) => (
              <li key={key} className="flex items-center gap-3">
                <IconTile icon="trophy" accent />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-title-md truncate">{ex(exercises.get(key), key)}</span>
                  <span className="t-body-md truncate text-on-surface-variant">
                    {prText.detail(
                      pr,
                      sets.find((s) => s.id === pr.setId),
                    )}
                  </span>
                </span>
                <span className="flex flex-col items-end">
                  <span className="t-title-md tabular-nums">{prText.value(pr)}</span>
                  <span className="t-body-md text-accent tabular-nums">{prText.diff(pr)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );

  const form = (
    <div className="flex flex-col gap-5">
      {untouched > 0 && (
        <p className="t-body-md flex items-center gap-2 rounded-md bg-surface px-3 py-2 text-on-surface-variant">
          <Icon name="info" size={18} />
          {t("finish.untouched", { n: untouched })}
        </p>
      )}
      <Section title={t("finish.rpe")}>
        <div className="grid grid-cols-10 gap-1.5" role="radiogroup" aria-label={t("finish.rpe")}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
            // biome-ignore lint/a11y/useSemanticElements: стилізована радіогрупа, стан через aria-checked
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={rpe === v}
              onClick={() => setRpe(rpe === v ? null : v)}
              className={cn(
                "h-11 rounded-md t-title-md tabular-nums transition-state",
                rpe === v
                  ? "bg-on-surface text-bg"
                  : "bg-surface-high text-on-surface hover:bg-surface-highest",
              )}
            >
              {v}
            </button>
          ))}
        </div>
      </Section>
      <label className="flex flex-col gap-2">
        <span className="t-label-sm text-on-surface-variant">{t("finish.note")}</span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder={t("finish.notePlaceholder")}
          className="t-body-lg w-full rounded-lg border border-outline-variant bg-surface p-3 text-on-surface outline-none focus:border-outline"
        />
      </label>
      {error && (
        <ErrorCard title={t("finish.failed")} message={error} onRetry={() => void save()} />
      )}
      <div className="flex gap-3">
        <Button
          className="h-14! flex-1 rounded-full! t-title-md"
          onClick={() => go({ tab: "session" })}
        >
          {t("finish.continue")}
        </Button>
        <Button
          className="h-14! flex-1 rounded-full! t-title-md bg-accent! text-on-accent! hover:brightness-110"
          disabled={busy}
          onClick={() => void save()}
        >
          {t("common.save")}
        </Button>
      </div>
    </div>
  );

  let body: ReactNode;
  if (layout === "compact") {
    body = (
      <div className="flex flex-col gap-6">
        {summary}
        {form}
      </div>
    );
  } else if (layout === "expanded") {
    body = (
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-6 rounded-xl border border-outline-variant bg-surface-low p-6">
        {summary}
        {form}
      </div>
    );
  } else {
    body = (
      <div className="grid grid-cols-2 items-start gap-6">
        {summary}
        {form}
      </div>
    );
  }
  return (
    <ScreenShell
      header={{ title: t("finish.title"), back }}
      immersive={layout === "compact"}
      primary={body}
    />
  );
}
