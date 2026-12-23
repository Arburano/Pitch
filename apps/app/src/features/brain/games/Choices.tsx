import { cn, Keycap } from "@study/ui";
import { useEffect } from "react";

/**
 * Чотири варіанти відповіді 2×2. Клавіші 1–4 на ПК (Keycap видно лише при pointer: fine).
 * `reveal` — підсвітити правильну й обрану після відповіді.
 */
export function Choices({
  options,
  onPick,
  disabled,
  reveal,
}: {
  options: number[];
  onPick: (value: number) => void;
  disabled?: boolean;
  reveal?: { answer: number; picked: number };
}) {
  useEffect(() => {
    if (disabled) return;
    const onKey = (e: KeyboardEvent) => {
      const i = Number(e.key) - 1;
      const value = options[i];
      if (value !== undefined && !e.repeat) onPick(value);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [options, onPick, disabled]);

  return (
    <div className="grid grid-cols-2 gap-3">
      {options.map((value, i) => {
        const isAnswer = reveal?.answer === value;
        const isWrongPick = reveal && reveal.picked === value && !isAnswer;
        return (
          <button
            key={value}
            type="button"
            disabled={disabled}
            onClick={() => onPick(value)}
            className={cn(
              "relative flex h-16 items-center justify-center rounded-lg border t-headline-md transition-state",
              isAnswer
                ? "border-accent bg-accent text-on-accent"
                : isWrongPick
                  ? "border-error text-error"
                  : "border-transparent bg-surface text-on-surface hover:bg-surface-high",
              disabled && !reveal && "opacity-40",
            )}
          >
            <span className="lining-nums tabular-nums">{value}</span>
            <Keycap className="absolute top-2 left-2">{i + 1}</Keycap>
          </button>
        );
      })}
    </div>
  );
}
