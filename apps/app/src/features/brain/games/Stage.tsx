import type { ReactNode } from "react";

/**
 * Розкладка вправи з кнопками: стан угорі, завдання посередині, кнопки внизу, де великі пальці.
 * Там, де екран невисокий або широкий, усе тримається купи.
 */
export function Stage({
  status,
  children,
  controls,
}: {
  status: ReactNode;
  children: ReactNode;
  controls?: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-8 compact:min-h-[calc(100dvh-7.5rem-var(--safe-top)-var(--safe-bottom))] landscape:gap-3">
      {status}
      <div className="flex flex-col justify-center compact:flex-1">{children}</div>
      {controls}
    </div>
  );
}
