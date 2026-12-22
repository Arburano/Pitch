import type { ExerciseView } from "@study/sport-module";
import { Input, Sheet, Skeleton } from "@study/ui";
import { useEffect, useState } from "react";
import { type MessageKey, useI18n } from "../../i18n";
import { useCommand } from "../../shared/data";
import { ExerciseThumb } from "../../shared/Figure";
import { useNames } from "../../shared/hooks";

/** Пошук у бібліотеці з невеликою затримкою (назва українською чи англійською, синонім). */
export function useExerciseSearch(q: string, limit = 30) {
  const [query, setQuery] = useState(q);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);
  return useCommand<{ total: number; items: ExerciseView[] }>("sport.exercise.search", {
    q: query,
    limit,
  });
}

/** Підпис вправи: «Barbell Squat, квадрицепс, штанга». */
export function exerciseCaption(e: ExerciseView, t: (k: MessageKey) => string, locale: string) {
  return [
    locale === "uk" && e.nameUk ? e.name : null,
    ...e.primary.slice(0, 2).map((m) => t(`muscle.${m}` as MessageKey)),
    e.equipment ? t(`eq.${e.equipment}` as MessageKey) : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Шторка «+ Вправа»: пошук і вибір вправи з бібліотеки. */
export function ExercisePicker({
  open,
  onClose,
  onPick,
  busy,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (e: ExerciseView) => void;
  busy?: boolean;
  error?: string | null;
}) {
  const { t, locale } = useI18n();
  const { ex } = useNames();
  const [q, setQ] = useState("");
  const results = useExerciseSearch(open ? q : "");
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setQ("");
          onClose();
        }
      }}
      title={t("day.addExercise")}
      description={t("day.addHint")}
      closeLabel={t("common.close")}
    >
      <div className="flex flex-col gap-3">
        <Input
          icon="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("lib.search")}
          aria-label={t("lib.search")}
        />
        {error && <p className="t-body-md text-danger">{error}</p>}
        {results.status === "loading" ? (
          <div className="flex flex-col gap-2" aria-busy>
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : results.status === "error" ? (
          <p className="t-body-md text-danger">{results.message}</p>
        ) : results.data.items.length === 0 ? (
          <p className="t-body-md text-on-surface-variant">{t("lib.empty")}</p>
        ) : (
          <ul className="flex flex-col">
            {results.data.items.map((e) => (
              <li key={e.key}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onPick(e)}
                  className="flex min-h-16 w-full items-center gap-3 py-2 text-left transition-state hover:opacity-70 disabled:opacity-40"
                >
                  <ExerciseThumb exercise={e} className="size-14" />
                  <span className="flex min-w-0 flex-col">
                    <span className="t-title-md">{ex(e, e.key)}</span>
                    <span className="t-body-md text-on-surface-variant">
                      {exerciseCaption(e, t, locale)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
