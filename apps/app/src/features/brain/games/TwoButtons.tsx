import { cn, Keycap } from "@study/ui";
import { type ReactNode, useEffect } from "react";

/** Дві великі кнопки під великі пальці; на ПК — стрілки ← і →. */
export function TwoButtons({
  left,
  right,
  onAnswer,
  disabled,
}: {
  left: ReactNode;
  right: ReactNode;
  onAnswer: (right: boolean) => void;
  disabled?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      onAnswer(e.key === "ArrowRight");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onAnswer]);

  const button = (isRight: boolean, content: ReactNode, key: string) => (
    <button
      type="button"
      disabled={disabled}
      // pointerdown, а не click: час відповіді не залежить від того, як довго тримають палець.
      onPointerDown={(e) => {
        if (e.button === 0) onAnswer(isRight);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onAnswer(isRight);
        }
      }}
      className={cn(
        "relative flex min-h-24 touch-manipulation items-center justify-center rounded-btn bg-surface-high px-3 text-center t-title-lg transition-state select-none",
        "active:bg-surface-highest mouse:hover:bg-surface-highest disabled:opacity-40 landscape:min-h-20",
      )}
    >
      {content}
      <Keycap className="absolute top-2 left-2">{key}</Keycap>
    </button>
  );
  return (
    <div className="grid w-full grid-cols-2 gap-3">
      {button(false, left, "←")}
      {button(true, right, "→")}
    </div>
  );
}
