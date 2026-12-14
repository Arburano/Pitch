import { cn, IconButton } from "@study/ui";
import type { TimerView } from "@study/workspace-module";
import { useI18n } from "../../i18n";
import { useTimerActions } from "../../shared/timerActions";
import { ActionButton } from "../../shared/ui";
import { MiniClock } from "./Clock";

/**
 * Міні-панель активного таймера. `bar` — над нижньою навігацією (compact), `top` — зверху
 * контенту (landscape / medium), `rail` — картка в підвалі рейки (expanded).
 * Тап по годиннику й назві відкриває повний таймер; Пауза/Продовжити і Стоп — окремі кнопки.
 */
export function MiniBar({ view, variant }: { view: TimerView; variant: "bar" | "top" | "rail" }) {
  const { t } = useI18n();
  const timer = useTimerActions();
  const paused = view.state === "paused";
  const title = view.taskTitle ?? view.projectName ?? t("timer.taskNone");
  const sub = view.taskTitle ? (view.projectName ?? t("inbox")) : null;
  const controls = (
    <span className="flex shrink-0 items-center gap-1">
      <IconButton
        icon={paused ? "play_arrow" : "pause"}
        label={paused ? t("timer.resume") : t("timer.pause")}
        onClick={paused ? timer.resume : timer.pause}
        className="rounded-full text-on-surface"
      />
      <IconButton
        icon="stop"
        label={t("timer.stop")}
        onClick={() => void timer.stop()}
        className="rounded-full text-on-surface"
      />
    </span>
  );
  const open = (
    <button
      type="button"
      onClick={timer.open}
      aria-label={`${t("timer.open")}: ${title}`}
      className={cn(
        "flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left",
        variant === "rail" && "flex-wrap gap-y-2",
      )}
    >
      <MiniClock entry={view.entry} />
      <span className={cn("flex min-w-0 flex-1 flex-col", variant === "rail" && "basis-full")}>
        <span className="t-label truncate">{title}</span>
        {sub && <span className="t-caption truncate text-on-surface-muted">{sub}</span>}
      </span>
    </button>
  );

  if (variant === "rail") {
    // Рейка 232px: годинник, назва й кнопки — трьома рядками, щоб нічого не налазило.
    return (
      <section
        aria-label={t("timer.mini")}
        className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface p-3"
      >
        {open}
        {view.otherActive > 0 && (
          <span className="t-caption text-on-surface-muted">{t("timer.other")}</span>
        )}
        <div className="grid grid-cols-2 gap-2">
          <ActionButton
            icon={paused ? "play_arrow" : "pause"}
            onClick={paused ? timer.resume : timer.pause}
            className="px-2"
          >
            {paused ? t("timer.resume") : t("timer.pause")}
          </ActionButton>
          <ActionButton icon="stop" onClick={() => void timer.stop()} className="px-2">
            {t("timer.stop")}
          </ActionButton>
        </div>
      </section>
    );
  }
  return (
    <section
      aria-label={t("timer.mini")}
      className={cn(
        "flex items-center gap-2 border-outline-variant bg-surface-low",
        variant === "bar"
          ? "fixed inset-x-0 bottom-[calc(var(--shell-bottomnav-h)+var(--safe-bottom))] z-20 h-(--ws-minibar) border-t pr-[calc(var(--s-2)+var(--safe-right))] pl-[calc(var(--s-4)+var(--safe-left))]"
          : "sticky top-0 z-10 min-h-12 border-b pt-safe pr-[calc(var(--s-4)+var(--safe-right))] pl-6",
      )}
    >
      {open}
      {controls}
    </section>
  );
}
