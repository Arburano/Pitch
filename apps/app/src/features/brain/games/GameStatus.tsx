import { cn, ProgressBar } from "@study/ui";
import { useT } from "../../../shared/i18n";
import type { Feedback } from "./useDeadline";

/** Скільки пройдено і чи влучна остання відповідь. */
export function GameStatus({
  index,
  total,
  feedback,
}: {
  index: number;
  total: number;
  feedback?: Feedback | null;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3">
      <ProgressBar value={index / total} label={t("training.progress")} />
      <p
        className={cn(
          "min-h-6 text-center t-title-md",
          feedback === "ok" ? "text-accent" : "text-error",
        )}
        aria-live="polite"
      >
        {feedback &&
          t(
            feedback === "ok"
              ? "training.correct"
              : feedback === "late"
                ? "training.late"
                : "training.wrongShort",
          )}
      </p>
    </div>
  );
}
