import { cn, Icon } from "@study/ui";
import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import type { Playback } from "./usePlayback";

/** Швидкості по колу: спершу повільніше — щоб розчути. */
export const RATES = [1, 0.8, 0.6, 1.25] as const;

/** Кнопки ходять репліками, а не секундами: швидкість · попередня · грати · наступна · ще раз. */
export function PlayControls({
  playback,
  rate,
  onRate,
  hasLines,
  dense = false,
  loop,
  className,
}: {
  playback: Playback;
  rate: number;
  onRate: (rate: number) => void;
  hasLines: boolean;
  /** Телефон горизонтально: нижчі кнопки. */
  dense?: boolean;
  /** Повтор рядка по колу замість «ще раз» (пісні). */
  loop?: { on: boolean; toggle: () => void };
  className?: string;
}) {
  const { t, locale } = useI18n();
  const next = RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length] ?? 1;
  const label = `${rate.toLocaleString(locale)}×`;
  return (
    <div className={cn("flex items-center justify-between", className)}>
      <Side
        label={t("player.speed", { value: label })}
        onClick={() => onRate(next)}
        active={rate !== 1}
      >
        <span className="t-title-md tabular-nums">{label}</span>
      </Side>
      <Side
        label={t(hasLines ? "player.prevCue" : "player.back10")}
        onClick={() =>
          hasLines ? playback.step(-1) : playback.seek(playback.second * 1000 - 10_000)
        }
      >
        <Icon name={hasLines ? "skip_previous" : "replay_10"} filled size={28} />
      </Side>
      <button
        type="button"
        aria-label={playback.playing ? t("player.pause") : t("player.play")}
        onClick={playback.toggle}
        className={cn(
          "flex items-center justify-center bg-accent text-on-accent transition-state mouse:hover:brightness-110",
          dense ? "size-14 rounded-btn" : "size-[74px] rounded-play",
        )}
      >
        <Icon name={playback.playing ? "pause" : "play_arrow"} filled size={dense ? 28 : 40} />
      </button>
      <Side
        label={t(hasLines ? "player.nextCue" : "player.forward10")}
        onClick={() =>
          hasLines ? playback.step(1) : playback.seek(playback.second * 1000 + 10_000)
        }
      >
        <Icon name={hasLines ? "skip_next" : "forward_10"} filled size={28} />
      </Side>
      {loop ? (
        <Side
          label={t("player.loop")}
          onClick={loop.toggle}
          active={loop.on}
          pressed={loop.on}
          disabled={!hasLines}
        >
          <Icon name="repeat_one" size={28} />
        </Side>
      ) : (
        <Side label={t("player.repeat")} onClick={playback.repeat} disabled={!hasLines}>
          <Icon name="replay" size={24} />
        </Side>
      )}
    </div>
  );
}

function Side({
  label,
  onClick,
  active,
  pressed,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex size-12 items-center justify-center rounded-md transition-state disabled:opacity-30 mouse:hover:bg-surface-high",
        active ? "text-accent" : "text-on-surface",
      )}
    >
      {children}
    </button>
  );
}
